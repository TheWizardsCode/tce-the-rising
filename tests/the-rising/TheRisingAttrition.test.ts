import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FACE_OFF_ATTRITION,
  FACE_OFF_ATTRITION_ENV_VAR,
  formatAttritionReadout,
  formatAttritionVictoryStrength,
  getFaceOffAttrition,
  parseFaceOffAttrition,
  resetFaceOffAttritionOverride,
  setFaceOffAttritionOverride,
} from '../../src/TheRisingAttrition';
import type { SlotAttrition } from '../../src/TheRisingRules';
import {
  getProgressionMechanic,
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
  type ProgressionMechanic,
} from '../../src/TheRisingProgression';

afterEach(() => {
  resetFaceOffAttritionOverride();
  resetProgressionMechanicOverride();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

/**
 * Re-import the module after `vi.resetModules()`, so a test observes a fresh
 * build-configuration read instead of the memoised value.
 */
async function freshModule(): Promise<typeof import('../../src/TheRisingAttrition')> {
  vi.resetModules();
  return import('../../src/TheRisingAttrition');
}

/** Raw values that explicitly configure the flag, each resolving to itself. */
const configuredOn: ReadonlyArray<string> = ['true', 'TRUE', ' true ', 'TrUe'];

/**
 * Raw values that are *not* an accepted boolean. Each resolves off with a
 * diagnostic; the offending value is named in the message.
 */
const unacceptedRawInputs: ReadonlyArray<unknown> = [
  '0',
  '1',
  'on',
  'off',
  'yes',
  'no',
  'attrition',
  0,
  1,
  false,
  true,
  {},
  [],
];

describe('TheRisingAttrition — exposed contract (AC1)', () => {
  it('defaults to on and honours the documented env var name', () => {
    expect(DEFAULT_FACE_OFF_ATTRITION).toBe(true);
    expect(FACE_OFF_ATTRITION_ENV_VAR).toBe('VITE_RISING_FACE_OFF_ATTRITION');
  });

  it('reads on when the variable is unset (the shipped default)', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, undefined);

    expect(mod.getFaceOffAttrition()).toBe(true);
    expect(mod.getFaceOffAttritionResolution().source).toBe('unset');
    expect(warn).toHaveBeenCalledTimes(1);
    // The fallback diagnostic must state the build now defaults to **on**.
    expect(warn.mock.calls[0][0]).toMatch(/defaulting to on/);
  });
});

describe('parseFaceOffAttrition — accepted booleans', () => {
  it.each(configuredOn)('resolves %j to on as configured', (raw) => {
    const resolution = parseFaceOffAttrition(raw);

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
      const resolution = parseFaceOffAttrition(raw);

      expect(resolution.enabled).toBe(false);
      expect(resolution.source).toBe('configured');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).toBeNull();
    },
  );
});

describe('parseFaceOffAttrition — fallbacks and diagnostics', () => {
  it('resolves blank input to on with a diagnostic that states the default', () => {
    for (const raw of ['', '   ', '\t\n']) {
      const resolution = parseFaceOffAttrition(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('empty');
      expect(resolution.diagnostic).toContain(FACE_OFF_ATTRITION_ENV_VAR);
      expect(resolution.diagnostic).toMatch(/defaulting to on/);
    }
  });

  it.each(unacceptedRawInputs)(
    'resolves unaccepted input %j to on, naming the offending value',
    (raw) => {
      const resolution = parseFaceOffAttrition(raw);
      const offending = typeof raw === 'string' ? raw.trim() : String(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('invalid');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).not.toBeNull();
      expect(resolution.diagnostic).toContain(FACE_OFF_ATTRITION_ENV_VAR);
      expect(resolution.diagnostic).toContain(offending);
      expect(resolution.diagnostic).toContain('"true"');
      expect(resolution.diagnostic).toContain('"false"');
      expect(resolution.diagnostic).toMatch(/defaulting to on/);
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
      Symbol('attrition'),
      () => 'true',
      hostile,
      { nested: hostile },
    ];

    for (const raw of inputs) {
      let resolution: ReturnType<typeof parseFaceOffAttrition> | undefined;
      expect(() => {
        resolution = parseFaceOffAttrition(raw);
      }).not.toThrow();

      expect(resolution!.enabled).toBe(true);
      expect(resolution!.diagnostic).not.toBeNull();
      expect(resolution!.diagnostic).toContain(FACE_OFF_ATTRITION_ENV_VAR);
    }
  });

  it('is pure: repeated calls with the same input give the same result', () => {
    expect(parseFaceOffAttrition('yes')).toEqual(parseFaceOffAttrition('yes'));
    expect(parseFaceOffAttrition(' true ')).toEqual(
      parseFaceOffAttrition(' true '),
    );
  });
});

describe('getFaceOffAttrition — build configuration (AC1)', () => {
  it('reads a configured "true" as on', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, 'true');

    expect(mod.getFaceOffAttrition()).toBe(true);
    expect(mod.getFaceOffAttritionResolution().source).toBe('configured');
  });

  it('reads a configured "false" as off', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, 'false');

    expect(mod.getFaceOffAttrition()).toBe(false);
    expect(mod.getFaceOffAttritionResolution().source).toBe('configured');
  });

  it('caches the build-config read: later env changes are not re-read', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, 'true');

    expect(mod.getFaceOffAttrition()).toBe(true);
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, 'false');
    expect(mod.getFaceOffAttrition()).toBe(true);
  });

  it('emits no diagnostic for a valid configured value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, 'true');

    mod.getFaceOffAttrition();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('attrition diagnostics — reported once (AC1)', () => {
  it('warns exactly once for an unaccepted build value, naming it', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, 'yes');

    expect(mod.getFaceOffAttrition()).toBe(true);
    mod.getFaceOffAttritionResolution();
    mod.getFaceOffAttrition();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(FACE_OFF_ATTRITION_ENV_VAR);
    expect(warn.mock.calls[0][0]).toContain('yes');
    expect(warn.mock.calls[0][0]).toMatch(/defaulting to on/);
  });

  it('warns exactly once for an unset build value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, undefined);

    mod.getFaceOffAttrition();
    mod.getFaceOffAttrition();
    mod.getFaceOffAttritionResolution();

    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('setFaceOffAttritionOverride / resetFaceOffAttritionOverride', () => {
  it('injects a value without touching the build config', () => {
    setFaceOffAttritionOverride(true);

    expect(getFaceOffAttrition()).toBe(true);
  });

  it('lets the override win over the configured env value', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, 'false');

    mod.setFaceOffAttritionOverride(true);
    expect(mod.getFaceOffAttrition()).toBe(true);

    mod.resetFaceOffAttritionOverride();
    expect(mod.getFaceOffAttrition()).toBe(false);
  });

  it('reset returns to the build-config value', () => {
    setFaceOffAttritionOverride(true);
    expect(getFaceOffAttrition()).toBe(true);

    resetFaceOffAttritionOverride();
    expect(getFaceOffAttrition()).toBe(DEFAULT_FACE_OFF_ATTRITION);
  });

  it('passing null clears the override (alias of reset)', () => {
    setFaceOffAttritionOverride(true);
    setFaceOffAttritionOverride(null);

    expect(getFaceOffAttrition()).toBe(DEFAULT_FACE_OFF_ATTRITION);
  });

  it('clears the override for a non-boolean value instead of corrupting the resolver', () => {
    setFaceOffAttritionOverride(true);
    expect(getFaceOffAttrition()).toBe(true);

    // Cast through unknown to simulate an untyped runtime caller passing garbage.
    setFaceOffAttritionOverride('sneaky' as unknown as boolean);

    expect(getFaceOffAttrition()).toBe(DEFAULT_FACE_OFF_ATTRITION);
  });
});

describe('orthogonality — attrition composes with both progression mechanics (AC1)', () => {
  const matrix: ReadonlyArray<{
    mechanic: ProgressionMechanic;
    attritionRaw: string;
    attritionExpected: boolean;
  }> = [
    { mechanic: 'progressiveFaceOff', attritionRaw: 'true', attritionExpected: true },
    { mechanic: 'progressiveFaceOff', attritionRaw: 'false', attritionExpected: false },
    { mechanic: 'instantFaceOff', attritionRaw: 'true', attritionExpected: true },
    { mechanic: 'instantFaceOff', attritionRaw: 'false', attritionExpected: false },
  ];

  it.each(matrix)(
    'resolves attrition=$attritionExpected independently of mechanic=$mechanic',
    async ({ mechanic, attritionRaw, attritionExpected }) => {
      vi.resetModules();
      vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, attritionRaw);
      vi.stubEnv('VITE_RISING_PROGRESSION_MECHANIC', mechanic);

      const attrition = await import('../../src/TheRisingAttrition');
      const progression = await import('../../src/TheRisingProgression');

      expect(attrition.getFaceOffAttrition()).toBe(attritionExpected);
      expect(progression.getProgressionMechanic()).toBe(mechanic);
    },
  );

  it('keeps the attrition value stable while the mechanic changes underneath it', async () => {
    const attrition = await freshModule();
    vi.stubEnv(FACE_OFF_ATTRITION_ENV_VAR, 'true');

    expect(attrition.getFaceOffAttrition()).toBe(true);
    expect(getProgressionMechanic()).toBe('progressiveFaceOff');

    setProgressionMechanicOverride('instantFaceOff');

    expect(getProgressionMechanic()).toBe('instantFaceOff');
    expect(attrition.getFaceOffAttrition()).toBe(true);
  });
});

describe('formatAttritionReadout — the panel states what the victor paid (AC3/AC5)', () => {
  /** A minimal aftermath record; the read-out reads only `damage`. */
  const aftermath = (damage: number, wiped = false): SlotAttrition => ({
    damage,
    winner: 'player',
    wiped,
    absorbed: [],
  });

  it('states the damage the battle took from the winning stack', () => {
    expect(formatAttritionReadout(aftermath(2))).toBe('-2 STR');
    // A wipe paid the victor's whole strength; the panel still names the cost.
    expect(formatAttritionReadout(aftermath(3, true))).toBe('-3 STR');
  });

  it('paints nothing when the contest cost the victor nothing', () => {
    // The shipped ruleset records no aftermath at all…
    expect(formatAttritionReadout(undefined)).toBe('');
    // …and a zero-damage record must not produce a `-0` read-out either.
    expect(formatAttritionReadout(aftermath(0))).toBe('');
  });
});

describe('formatAttritionVictoryStrength — the winner row shows before → after (AC2/AC3)', () => {
  /** A minimal aftermath record; the formatter reads only `damage` and `wiped`. */
  const aftermath = (damage: number, wiped = false): SlotAttrition => ({
    damage,
    winner: 'player',
    wiped,
    absorbed: [],
  });

  it('states the victor’s pre- and post-damage strength, so a survivor is visibly weakened', () => {
    // The producer’s rejection read the panel’s bare `3` as “not reduced”: the
    // two-value form makes the 3 → 1 aftermath explicit at the moment of battle.
    expect(formatAttritionVictoryStrength(3, aftermath(2))).toBe('3 → 1');
    // A support-bonus winner keeps the bonus it did not pay, so the row is the
    // contest total minus the base-strength damage (4 → 2 for a +1 helper).
    expect(formatAttritionVictoryStrength(4, aftermath(2))).toBe('4 → 2');
  });

  it('states the wiped victor as gone', () => {
    expect(formatAttritionVictoryStrength(3, aftermath(3, true))).toBe('3 → 0');
    expect(formatAttritionVictoryStrength(1, aftermath(2, true))).toBe('1 → 0');
  });

  it('keeps the bare contest total when the victor paid nothing', () => {
    expect(formatAttritionVictoryStrength(3, undefined)).toBe('3');
    expect(formatAttritionVictoryStrength(3, aftermath(0))).toBe('3');
    // A hand-built non-finite total degrades to 0 rather than painting `NaN`.
    expect(formatAttritionVictoryStrength(Number.NaN, undefined)).toBe('0');
  });
});
