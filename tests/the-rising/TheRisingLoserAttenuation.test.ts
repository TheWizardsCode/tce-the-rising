import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FACE_OFF_LOSER_ATTENUATION,
  FACE_OFF_LOSER_ATTENUATION_ENV_VAR,
  getFaceOffLoserAttenuation,
  parseFaceOffLoserAttenuation,
  resetFaceOffLoserAttenuationOverride,
  setFaceOffLoserAttenuationOverride,
} from '../../src/TheRisingLoserAttenuation';
import {
  getProgressionMechanic,
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
  type ProgressionMechanic,
} from '../../src/TheRisingProgression';

afterEach(() => {
  resetFaceOffLoserAttenuationOverride();
  resetProgressionMechanicOverride();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

/**
 * Re-import the module after `vi.resetModules()`, so a test observes a fresh
 * build-configuration read instead of the memoised value.
 */
async function freshModule(): Promise<typeof import('../../src/TheRisingLoserAttenuation')> {
  vi.resetModules();
  return import('../../src/TheRisingLoserAttenuation');
}

/** Raw values that explicitly configure the flag, each resolving to itself. */
const configuredOn: ReadonlyArray<string> = ['true', 'TRUE', ' true ', 'TrUe'];

/**
 * Raw values that are *not* an accepted boolean. Each resolves on with a
 * diagnostic; the offending value is named in the message.
 */
const unacceptedRawInputs: ReadonlyArray<unknown> = [
  '0',
  '1',
  'on',
  'off',
  'yes',
  'no',
  'attenuation',
  0,
  1,
  false,
  true,
  {},
  [],
];

describe('TheRisingLoserAttenuation — exposed contract (AC5)', () => {
  it('defaults to on and honours the documented env var name', () => {
    expect(DEFAULT_FACE_OFF_LOSER_ATTENUATION).toBe(true);
    expect(FACE_OFF_LOSER_ATTENUATION_ENV_VAR).toBe('VITE_RISING_FACE_OFF_LOSER_ATTENUATION');
  });
});

describe('parseFaceOffLoserAttenuation — accepted booleans (AC2)', () => {
  it.each(configuredOn)('resolves %j to on as configured', (raw) => {
    const resolution = parseFaceOffLoserAttenuation(raw);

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
      const resolution = parseFaceOffLoserAttenuation(raw);

      expect(resolution.enabled).toBe(false);
      expect(resolution.source).toBe('configured');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).toBeNull();
    },
  );
});

describe('parseFaceOffLoserAttenuation — fallbacks and diagnostics (AC2)', () => {
  it('resolves blank input to on with a diagnostic that states the default', () => {
    for (const raw of ['', '   ', '\t\n']) {
      const resolution = parseFaceOffLoserAttenuation(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('empty');
      expect(resolution.diagnostic).toContain(FACE_OFF_LOSER_ATTENUATION_ENV_VAR);
      expect(resolution.diagnostic).toMatch(/defaulting to on/);
    }
  });

  it.each(unacceptedRawInputs)(
    'resolves unaccepted input %j to on, naming the offending value',
    (raw) => {
      const resolution = parseFaceOffLoserAttenuation(raw);
      const offending = typeof raw === 'string' ? raw.trim() : String(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('invalid');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).not.toBeNull();
      expect(resolution.diagnostic).toContain(FACE_OFF_LOSER_ATTENUATION_ENV_VAR);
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
      Symbol('attenuation'),
      () => 'true',
      hostile,
      { nested: hostile },
    ];

    for (const raw of inputs) {
      let resolution: ReturnType<typeof parseFaceOffLoserAttenuation> | undefined;
      expect(() => {
        resolution = parseFaceOffLoserAttenuation(raw);
      }).not.toThrow();

      expect(resolution!.enabled).toBe(true);
      expect(resolution!.diagnostic).not.toBeNull();
      expect(resolution!.diagnostic).toContain(FACE_OFF_LOSER_ATTENUATION_ENV_VAR);
    }
  });

  it('is pure: repeated calls with the same input give the same result', () => {
    expect(parseFaceOffLoserAttenuation('yes')).toEqual(parseFaceOffLoserAttenuation('yes'));
    expect(parseFaceOffLoserAttenuation(' true ')).toEqual(
      parseFaceOffLoserAttenuation(' true '),
    );
  });
});

describe('getFaceOffLoserAttenuation — build configuration (AC3)', () => {
  it('reads a configured "true" as on', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'true');

    expect(mod.getFaceOffLoserAttenuation()).toBe(true);
    expect(mod.getFaceOffLoserAttenuationResolution().source).toBe('configured');
  });

  it('reads a configured "false" as off', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'false');

    expect(mod.getFaceOffLoserAttenuation()).toBe(false);
    expect(mod.getFaceOffLoserAttenuationResolution().source).toBe('configured');
  });

  it('caches the build-config read: later env changes are not re-read', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'true');

    expect(mod.getFaceOffLoserAttenuation()).toBe(true);
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'false');
    expect(mod.getFaceOffLoserAttenuation()).toBe(true);
  });

  it('emits no diagnostic for a valid configured value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'true');

    mod.getFaceOffLoserAttenuation();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('attenuation diagnostics — reported once (AC3)', () => {
  it('warns exactly once for an unaccepted build value, naming it', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'yes');

    expect(mod.getFaceOffLoserAttenuation()).toBe(true);
    mod.getFaceOffLoserAttenuationResolution();
    mod.getFaceOffLoserAttenuation();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(FACE_OFF_LOSER_ATTENUATION_ENV_VAR);
    expect(warn.mock.calls[0][0]).toContain('yes');
    expect(warn.mock.calls[0][0]).toMatch(/defaulting to on/);
  });

  it('warns exactly once for an unset build value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, undefined);

    mod.getFaceOffLoserAttenuation();
    mod.getFaceOffLoserAttenuation();
    mod.getFaceOffLoserAttenuationResolution();

    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('setFaceOffLoserAttenuationOverride / resetFaceOffLoserAttenuationOverride (AC4)', () => {
  it('injects a value without touching the build config', () => {
    setFaceOffLoserAttenuationOverride(true);

    expect(getFaceOffLoserAttenuation()).toBe(true);
  });

  it('lets the override win over the configured env value', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'false');

    mod.setFaceOffLoserAttenuationOverride(true);
    expect(mod.getFaceOffLoserAttenuation()).toBe(true);

    mod.resetFaceOffLoserAttenuationOverride();
    expect(mod.getFaceOffLoserAttenuation()).toBe(false);
  });

  it('reset returns to the build-config value', () => {
    setFaceOffLoserAttenuationOverride(true);
    expect(getFaceOffLoserAttenuation()).toBe(true);

    resetFaceOffLoserAttenuationOverride();
    expect(getFaceOffLoserAttenuation()).toBe(DEFAULT_FACE_OFF_LOSER_ATTENUATION);
  });

  it('passing null clears the override (alias of reset)', () => {
    setFaceOffLoserAttenuationOverride(true);
    setFaceOffLoserAttenuationOverride(null);

    expect(getFaceOffLoserAttenuation()).toBe(DEFAULT_FACE_OFF_LOSER_ATTENUATION);
  });

  it('clears the override for a non-boolean value instead of corrupting the resolver', () => {
    setFaceOffLoserAttenuationOverride(true);
    expect(getFaceOffLoserAttenuation()).toBe(true);

    // Cast through unknown to simulate an untyped runtime caller passing garbage.
    setFaceOffLoserAttenuationOverride('sneaky' as unknown as boolean);

    expect(getFaceOffLoserAttenuation()).toBe(DEFAULT_FACE_OFF_LOSER_ATTENUATION);
  });
});

describe('orthogonality — attenuation composes with both progression mechanics (AC5)', () => {
  const matrix: ReadonlyArray<{
    mechanic: ProgressionMechanic;
    attenuationRaw: string;
    attenuationExpected: boolean;
  }> = [
    { mechanic: 'progressiveFaceOff', attenuationRaw: 'true', attenuationExpected: true },
    { mechanic: 'progressiveFaceOff', attenuationRaw: 'false', attenuationExpected: false },
    { mechanic: 'instantFaceOff', attenuationRaw: 'true', attenuationExpected: true },
    { mechanic: 'instantFaceOff', attenuationRaw: 'false', attenuationExpected: false },
  ];

  it.each(matrix)(
    'resolves attenuation=$attenuationExpected independently of mechanic=$mechanic',
    async ({ mechanic, attenuationRaw, attenuationExpected }) => {
      vi.resetModules();
      vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, attenuationRaw);
      vi.stubEnv('VITE_RISING_PROGRESSION_MECHANIC', mechanic);

      const attenuation = await import('../../src/TheRisingLoserAttenuation');
      const progression = await import('../../src/TheRisingProgression');

      expect(attenuation.getFaceOffLoserAttenuation()).toBe(attenuationExpected);
      expect(progression.getProgressionMechanic()).toBe(mechanic);
    },
  );

  it('keeps the attenuation value stable while the mechanic changes underneath it', async () => {
    const attenuation = await freshModule();
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'true');

    expect(attenuation.getFaceOffLoserAttenuation()).toBe(true);
    expect(getProgressionMechanic()).toBe('progressiveFaceOff');

    setProgressionMechanicOverride('instantFaceOff');

    expect(getProgressionMechanic()).toBe('instantFaceOff');
    expect(attenuation.getFaceOffLoserAttenuation()).toBe(true);
  });
});

describe('shipped behaviour is unchanged when the attenuation flag is off (AC8)', () => {
  it('reads off when explicitly configured off, leaving the legacy ruleset in charge', async () => {
    const mod = await freshModule();
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'false');

    expect(mod.getFaceOffLoserAttenuation()).toBe(false);
    expect(mod.getFaceOffLoserAttenuationResolution().enabled).toBe(false);
  });

  it('resolves orthogonally to the support-sweep flag, so the shipped sweep is untouched', async () => {
    // The support-sweep resolver is the ruleset this child leaves in place when
    // the attenuation flag is off; adding the new resolver must never change
    // its value.
    vi.resetModules();
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'false');
    vi.stubEnv('VITE_RISING_FACE_OFF_SUPPORT_SWEEP', 'true');

    const attenuation = await import('../../src/TheRisingLoserAttenuation');
    const sweep = await import('../../src/TheRisingSupportSweep');

    expect(attenuation.getFaceOffLoserAttenuation()).toBe(false);
    expect(sweep.getFaceOffSupportSweep()).toBe(true);
  });

  it('resolves orthogonally to the attrition flag, so the winner-pays rule is untouched', async () => {
    vi.resetModules();
    vi.stubEnv(FACE_OFF_LOSER_ATTENUATION_ENV_VAR, 'false');
    vi.stubEnv('VITE_RISING_FACE_OFF_ATTRITION', 'true');

    const attenuation = await import('../../src/TheRisingLoserAttenuation');
    const attrition = await import('../../src/TheRisingAttrition');

    expect(attenuation.getFaceOffLoserAttenuation()).toBe(false);
    expect(attrition.getFaceOffAttrition()).toBe(true);
  });
});
