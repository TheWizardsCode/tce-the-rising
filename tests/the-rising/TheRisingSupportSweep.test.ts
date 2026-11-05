import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_FACE_OFF_SUPPORT_SWEEP,
  FACE_OFF_SUPPORT_SWEEP_ENV_VAR,
  getFaceOffSupportSweep,
  parseFaceOffSupportSweep,
  resetFaceOffSupportSweepOverride,
  setFaceOffSupportSweepOverride,
} from '../../src/TheRisingSupportSweep';
import {
  DEFAULT_FACE_OFF_ATTRITION,
  getFaceOffAttrition,
  resetFaceOffAttritionOverride,
} from '../../src/TheRisingAttrition';
import {
  DEFAULT_TIMELINE_VICTORY,
  getTimelineVictory,
  resetTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';

afterEach(() => {
  resetFaceOffSupportSweepOverride();
  resetFaceOffAttritionOverride();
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

  it('leaves the attrition and timeline-victory flags untouched', () => {
    // The flag composes with both other rulesets: overriding the sweep must not
    // move the sibling resolvers' values.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setFaceOffSupportSweepOverride(false);

    expect(getFaceOffSupportSweep()).toBe(false);
    expect(getFaceOffAttrition()).toBe(DEFAULT_FACE_OFF_ATTRITION);
    expect(getTimelineVictory()).toBe(DEFAULT_TIMELINE_VICTORY);
  });
});
