import { afterEach, describe, expect, it, vi } from 'vitest';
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
