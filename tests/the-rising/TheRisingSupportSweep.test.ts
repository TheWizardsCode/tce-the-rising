import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resolveBoardFaceOffs,
  resolveImmediateFaceOffs,
} from '../../src/TheRisingRules';
import {
  buildAttritionBoard,
  type AttritionMember,
  type AttritionStack,
} from './attritionFixtures';
import {
  DEFAULT_FACE_OFF_SUPPORT_SWEEP,
  FACE_OFF_SUPPORT_SWEEP_ENV_VAR,
  getFaceOffSupportSweep,
  parseFaceOffSupportSweep,
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import {
  DEFAULT_TIMELINE_VICTORY,
  getTimelineVictory,
  resetTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';

afterEach(() => {
  resetFaceOffSupportSweepOverride();
  resetTimelineVictoryOverride();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

/**
 * Re-import the module after `vi.resetModules()`, so a test observes a fresh
 * build-configuration read instead of the memoised value.
 */
async function freshModule(): Promise<
  typeof import('../../src/TheRisingSupportSweep')
> {
  vi.resetModules();
  return import('../../src/TheRisingSupportSweep');
}

/** Raw values that explicitly configure the flag on, each resolving to on. */
const configuredOn: ReadonlyArray<string> = ['true', 'TRUE', ' true ', 'TrUe'];

/** Raw values that explicitly configure the flag off, each resolving to off. */
const configuredOff: ReadonlyArray<string> = [
  'false',
  'FALSE',
  ' false ',
  'FaLsE',
];

/**
 * Raw values that are *not* an accepted boolean. Each resolves to the
 * on-by-default value with a diagnostic; the offending value is named in the
 * message.
 */
const unacceptedRawInputs: ReadonlyArray<unknown> = [
  '0',
  '1',
  'on',
  'off',
  'yes',
  'no',
  'sweep',
  0,
  1,
  false,
  true,
  {},
  [],
];

describe('TheRisingSupportSweep — exposed contract (AC1)', () => {
  it('defaults to on and honours the documented env var name', () => {
    expect(DEFAULT_FACE_OFF_SUPPORT_SWEEP).toBe(true);
    expect(FACE_OFF_SUPPORT_SWEEP_ENV_VAR).toBe(
      'VITE_RISING_FACE_OFF_SUPPORT_SWEEP',
    );
  });

  it('reads on when the variable is unset (the shipped default)', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, undefined);

    expect(mod.getFaceOffSupportSweep()).toBe(true);
    expect(mod.getFaceOffSupportSweepResolution().source).toBe('unset');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('parseFaceOffSupportSweep — accepted booleans', () => {
  it.each(configuredOn)('resolves %j to on as configured', (raw) => {
    const resolution = parseFaceOffSupportSweep(raw);

    expect(resolution.enabled).toBe(true);
    expect(resolution.source).toBe('configured');
    expect(resolution.raw).toBe(raw);
    expect(resolution.diagnostic).toBeNull();
  });

  it.each(configuredOff)(
    'resolves %j to off as configured, without a fallback diagnostic',
    (raw) => {
      // 'false' is an *accepted* value (trimmed, case-insensitive), not a
      // fallback: diagnostics are reserved for unset/blank/unaccepted input so
      // a deliberately disabled build never logs a warning.
      const resolution = parseFaceOffSupportSweep(raw);

      expect(resolution.enabled).toBe(false);
      expect(resolution.source).toBe('configured');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).toBeNull();
    },
  );
});

describe('parseFaceOffSupportSweep — fallbacks and diagnostics', () => {
  it('resolves blank input to on with a diagnostic', () => {
    for (const raw of ['', '   ', '\t\n']) {
      const resolution = parseFaceOffSupportSweep(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('empty');
      expect(resolution.diagnostic).toContain(FACE_OFF_SUPPORT_SWEEP_ENV_VAR);
    }
  });

  it.each(unacceptedRawInputs)(
    'resolves unaccepted input %j to on, naming the offending value',
    (raw) => {
      const resolution = parseFaceOffSupportSweep(raw);
      const offending = typeof raw === 'string' ? raw.trim() : String(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('invalid');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).not.toBeNull();
      expect(resolution.diagnostic).toContain(FACE_OFF_SUPPORT_SWEEP_ENV_VAR);
      expect(resolution.diagnostic).toContain(offending);
      expect(resolution.diagnostic).toContain('"true"');
      expect(resolution.diagnostic).toContain('"false"');
    },
  );

  it('never throws on hostile input and always reports on with a diagnostic', () => {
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
      Symbol('sweep'),
      () => 'true',
      hostile,
      { nested: hostile },
    ];

    for (const raw of inputs) {
      let resolution: ReturnType<typeof parseFaceOffSupportSweep> | undefined;
      expect(() => {
        resolution = parseFaceOffSupportSweep(raw);
      }).not.toThrow();

      expect(resolution!.enabled).toBe(true);
      expect(resolution!.diagnostic).not.toBeNull();
      expect(resolution!.diagnostic).toContain(FACE_OFF_SUPPORT_SWEEP_ENV_VAR);
    }
  });

  it('is pure: repeated calls with the same input give the same result', () => {
    expect(parseFaceOffSupportSweep('yes')).toEqual(
      parseFaceOffSupportSweep('yes'),
    );
    expect(parseFaceOffSupportSweep(' false ')).toEqual(
      parseFaceOffSupportSweep(' false '),
    );
  });
});

describe('getFaceOffSupportSweep — build configuration (AC1)', () => {
  it('reads a configured "true" as on', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, 'true');

    expect(mod.getFaceOffSupportSweep()).toBe(true);
    expect(mod.getFaceOffSupportSweepResolution().source).toBe('configured');
  });

  it('reads a configured "false" as off (legacy ruleset)', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, 'false');

    expect(mod.getFaceOffSupportSweep()).toBe(false);
    expect(mod.getFaceOffSupportSweepResolution().source).toBe('configured');
  });

  it('resolves blank input to on (on-by-default fallback)', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, '   ');

    expect(mod.getFaceOffSupportSweep()).toBe(true);
    expect(mod.getFaceOffSupportSweepResolution().source).toBe('empty');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('resolves an unrecognised value to on with one diagnostic', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, 'maybe');

    expect(mod.getFaceOffSupportSweep()).toBe(true);
    expect(mod.getFaceOffSupportSweepResolution().source).toBe('invalid');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('caches the build-config read: later env changes are not re-read', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, 'true');

    expect(mod.getFaceOffSupportSweep()).toBe(true);
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, 'false');
    expect(mod.getFaceOffSupportSweep()).toBe(true);
  });

  it('emits no diagnostic for a valid configured value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, 'false');

    mod.getFaceOffSupportSweep();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('support-sweep diagnostics — reported once (AC1)', () => {
  it('warns exactly once for an unaccepted build value, naming it', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, 'yes');

    expect(mod.getFaceOffSupportSweep()).toBe(true);
    mod.getFaceOffSupportSweepResolution();
    mod.getFaceOffSupportSweep();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(FACE_OFF_SUPPORT_SWEEP_ENV_VAR);
    expect(warn.mock.calls[0][0]).toContain('yes');
  });

  it('warns exactly once for an unset build value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, undefined);

    mod.getFaceOffSupportSweep();
    mod.getFaceOffSupportSweep();
    mod.getFaceOffSupportSweepResolution();

    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('setFaceOffSupportSweepOverride / resetFaceOffSupportSweepOverride', () => {
  it('injects a value without touching the build config', () => {
    setFaceOffSupportSweepOverride(false);

    expect(getFaceOffSupportSweep()).toBe(false);
  });

  it('lets the override win over the configured env value', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_SUPPORT_SWEEP_ENV_VAR, 'true');

    mod.setFaceOffSupportSweepOverride(false);
    expect(mod.getFaceOffSupportSweep()).toBe(false);

    mod.resetFaceOffSupportSweepOverride();
    expect(mod.getFaceOffSupportSweep()).toBe(true);
  });

  it('reset returns to the build-config value', () => {
    setFaceOffSupportSweepOverride(false);
    expect(getFaceOffSupportSweep()).toBe(false);

    resetFaceOffSupportSweepOverride();
    expect(getFaceOffSupportSweep()).toBe(DEFAULT_FACE_OFF_SUPPORT_SWEEP);
  });

  it('passing null clears the override (alias of reset)', () => {
    setFaceOffSupportSweepOverride(false);
    setFaceOffSupportSweepOverride(null);

    expect(getFaceOffSupportSweep()).toBe(DEFAULT_FACE_OFF_SUPPORT_SWEEP);
  });

  it('clears the override for a non-boolean value instead of corrupting the resolver', () => {
    setFaceOffSupportSweepOverride(false);
    expect(getFaceOffSupportSweep()).toBe(false);

    // Cast through unknown to simulate an untyped runtime caller passing garbage.
    setFaceOffSupportSweepOverride('sneaky' as unknown as boolean);

    expect(getFaceOffSupportSweep()).toBe(DEFAULT_FACE_OFF_SUPPORT_SWEEP);
  });

  it('leaves the timeline-victory flag untouched', () => {
    // The flag composes with the other rulesets: overriding the sweep must not
    // move the sibling resolver's value.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setFaceOffSupportSweepOverride(false);

    expect(getFaceOffSupportSweep()).toBe(false);
    expect(getTimelineVictory()).toBe(DEFAULT_TIMELINE_VICTORY);
  });
});

// ── Sweep composition with damage removal (RISE-0MWKP0TBI008J0SH) ──
//
// The support sweep decides **which** contributing supporters a defeat costs;
// the symmetric damage exchange decides what the damage itself removes. Both
// may name the same card, so the resolver's `recordRemoval` de-duplication is
// what keeps a removed supporter counted exactly once (AC4).

/** The contested slot of every composition fixture (non-zero: no slot-0 shift). */
const CONTESTED_SLOT = 1;

/** One adult window shared by every card, so every neighbour is eligible. */
const ADULT_YEARS = { birthYear: 1100, deathYear: 1200 } as const;

function member(cardId: string, strength: number): AttritionMember {
  return { cardId, strength, ...ADULT_YEARS };
}

function stack(
  side: AttritionStack['side'],
  slotIndex: number,
  members: readonly AttritionMember[],
): AttritionStack {
  return { side, slotIndex, members };
}

function countOf(ids: readonly string[], cardId: string): number {
  return ids.filter((id) => id === cardId).length;
}

/**
 * A win whose losing supporter is targeted by **both** removal sources.
 *
 * Player (winner): champion 6. Adversary (loser): champion 1 + supporter 1. The
 * player's 6 damage removes the adversary champion and then spills onto the
 * supporter; the losing side's sweep also names that supporter.
 */
function sweptLosingSupporterBoard(): AttritionStack[] {
  return [
    stack('player', CONTESTED_SLOT, [member('p-champ', 6)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 1)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
  ];
}

/**
 * An exact tie with a contributing supporter on **each** side.
 *
 * Player: champion 2 + supporter 1 = 3. Adversary: champion 2 + supporter 1 = 3.
 * A tie is a mutual destruction, so the contested stacks leave and both sides'
 * contributing supporters are swept — with no damage exchange to reach them.
 */
function tiedSupportersBoard(): AttritionStack[] {
  return [
    stack('player', 0, [member('p-sup', 1)]),
    stack('player', CONTESTED_SLOT, [member('p-champ', 2)]),
    stack('adversary', CONTESTED_SLOT, [member('a-champ', 2)]),
    stack('adversary', CONTESTED_SLOT + 1, [member('a-sup', 1)]),
  ];
}

describe('support sweep — composes with damage removal (AC4)', () => {
  it('removes a losing supporter exactly once when damage and sweep both target it', () => {
    setFaceOffSupportSweepOverride(true);
    const board = buildAttritionBoard(sweptLosingSupporterBoard());

    const shared = resolveBoardFaceOffs(board);
    const faceOff = shared.faceOffs[0]!;
    const step = resolveImmediateFaceOffs(board, {
      side: 'player',
      slotIndex: CONTESTED_SLOT,
    }).steps[0]!;

    // The damage spill takes the champion then the supporter; the sweep names
    // the same helper. The card is recorded once on every removal surface.
    expect(faceOff.removedCardIds).toContain('a-champ');
    expect(countOf(faceOff.removedCardIds, 'a-sup')).toBe(1);
    expect(countOf(shared.removedCardIds, 'a-sup')).toBe(1);
    expect(countOf(step.removedCardIds, 'a-sup')).toBe(1);
  });

  it('still removes the losing supporter by damage when the sweep is off', () => {
    setFaceOffSupportSweepOverride(false);
    const board = buildAttritionBoard(sweptLosingSupporterBoard());

    const shared = resolveBoardFaceOffs(board);

    // Composition is not a dependency: the symmetric exchange alone removes the
    // losing champion and its supporter, each once, with the sweep disabled.
    expect(countOf(shared.removedCardIds, 'a-champ')).toBe(1);
    expect(countOf(shared.removedCardIds, 'a-sup')).toBe(1);
    // The winning champion survives at the strength the exchange left it.
    expect(
      shared.swept.cards.map((card) => `${card.cardId}:${card.strength}`),
    ).toEqual(['p-champ:4']);
  });

  it('sweeps both sides\u2019 supporters once on a tie, where no damage reaches them', () => {
    setFaceOffSupportSweepOverride(true);
    const board = buildAttritionBoard(tiedSupportersBoard());

    const shared = resolveBoardFaceOffs(board);
    const faceOff = shared.faceOffs[0]!;
    const step = resolveImmediateFaceOffs(board, {
      side: 'player',
      slotIndex: CONTESTED_SLOT,
    }).steps[0]!;

    // A tie reports no exchange, so the supporters can only leave via the sweep.
    expect(faceOff.exchange.player.dealt).toBe(0);
    expect(faceOff.exchange.adversary.dealt).toBe(0);
    expect(countOf(faceOff.removedCardIds, 'p-sup')).toBe(1);
    expect(countOf(faceOff.removedCardIds, 'a-sup')).toBe(1);
    expect(countOf(step.removedCardIds, 'p-sup')).toBe(1);
    expect(countOf(step.removedCardIds, 'a-sup')).toBe(1);
    expect(shared.swept.cards).toEqual([]);
    expect(step.outcome).toBe('tie');
  });

  it('leaves both supporters in place on a tie when the sweep is off', () => {
    setFaceOffSupportSweepOverride(false);
    const board = buildAttritionBoard(tiedSupportersBoard());

    const shared = resolveBoardFaceOffs(board);

    // Without the sweep a tie removes only the contested stacks, exactly as the
    // legacy removal scope did — the supporters survive at full strength.
    expect(shared.removedCardIds).not.toContain('p-sup');
    expect(shared.removedCardIds).not.toContain('a-sup');
    expect(
      shared.swept.cards.map((card) => `${card.cardId}:${card.strength}`).sort(),
    ).toEqual(['a-sup:1', 'p-sup:1']);
  });
});
