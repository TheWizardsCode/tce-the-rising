import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TIMELINE_VICTORY,
  TIMELINE_VICTORY_ENV_VAR,
  getTimelineVictory,
  parseTimelineVictory,
  resetTimelineVictoryOverride,
  setTimelineVictoryOverride,
} from '../../src/TheRisingTimelineVictory';

afterEach(() => {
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
  typeof import('../../src/TheRisingTimelineVictory')
> {
  vi.resetModules();
  return import('../../src/TheRisingTimelineVictory');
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
  'timeline',
  0,
  1,
  false,
  true,
  {},
  [],
];

describe('TheRisingTimelineVictory — exposed contract (AC1)', () => {
  it('defaults to on and honours the documented env var name', () => {
    expect(DEFAULT_TIMELINE_VICTORY).toBe(true);
    expect(TIMELINE_VICTORY_ENV_VAR).toBe('VITE_RISING_TIMELINE_VICTORY');
  });

  it('reads on when the variable is unset (the shipped default)', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, undefined);

    expect(mod.getTimelineVictory()).toBe(true);
    expect(mod.getTimelineVictoryResolution().source).toBe('unset');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('parseTimelineVictory — accepted booleans', () => {
  it.each(configuredOn)('resolves %j to on as configured', (raw) => {
    const resolution = parseTimelineVictory(raw);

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
      const resolution = parseTimelineVictory(raw);

      expect(resolution.enabled).toBe(false);
      expect(resolution.source).toBe('configured');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).toBeNull();
    },
  );
});

describe('parseTimelineVictory — fallbacks and diagnostics', () => {
  it('resolves blank input to on with a diagnostic', () => {
    for (const raw of ['', '   ', '\t\n']) {
      const resolution = parseTimelineVictory(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('empty');
      expect(resolution.diagnostic).toContain(TIMELINE_VICTORY_ENV_VAR);
    }
  });

  it.each(unacceptedRawInputs)(
    'resolves unaccepted input %j to on, naming the offending value',
    (raw) => {
      const resolution = parseTimelineVictory(raw);
      const offending = typeof raw === 'string' ? raw.trim() : String(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('invalid');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).not.toBeNull();
      expect(resolution.diagnostic).toContain(TIMELINE_VICTORY_ENV_VAR);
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
      Symbol('timeline'),
      () => 'true',
      hostile,
      { nested: hostile },
    ];

    for (const raw of inputs) {
      let resolution: ReturnType<typeof parseTimelineVictory> | undefined;
      expect(() => {
        resolution = parseTimelineVictory(raw);
      }).not.toThrow();

      expect(resolution!.enabled).toBe(true);
      expect(resolution!.diagnostic).not.toBeNull();
      expect(resolution!.diagnostic).toContain(TIMELINE_VICTORY_ENV_VAR);
    }
  });

  it('is pure: repeated calls with the same input give the same result', () => {
    expect(parseTimelineVictory('yes')).toEqual(parseTimelineVictory('yes'));
    expect(parseTimelineVictory(' false ')).toEqual(
      parseTimelineVictory(' false '),
    );
  });
});

describe('getTimelineVictory — build configuration (AC1)', () => {
  it('reads a configured "true" as on', async () => {
    const mod = await freshModule();
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, 'true');

    expect(mod.getTimelineVictory()).toBe(true);
    expect(mod.getTimelineVictoryResolution().source).toBe('configured');
  });

  it('reads a configured "false" as off', async () => {
    const mod = await freshModule();
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, 'false');

    expect(mod.getTimelineVictory()).toBe(false);
    expect(mod.getTimelineVictoryResolution().source).toBe('configured');
  });

  it('resolves blank input to on (on-by-default fallback)', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, '   ');

    expect(mod.getTimelineVictory()).toBe(true);
    expect(mod.getTimelineVictoryResolution().source).toBe('empty');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('resolves an unrecognised value to on with one diagnostic', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, 'maybe');

    expect(mod.getTimelineVictory()).toBe(true);
    expect(mod.getTimelineVictoryResolution().source).toBe('invalid');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('caches the build-config read: later env changes are not re-read', async () => {
    const mod = await freshModule();
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, 'true');

    expect(mod.getTimelineVictory()).toBe(true);
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, 'false');
    expect(mod.getTimelineVictory()).toBe(true);
  });

  it('emits no diagnostic for a valid configured value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, 'false');

    mod.getTimelineVictory();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('timeline-victory diagnostics — reported once (AC1)', () => {
  it('warns exactly once for an unaccepted build value, naming it', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, 'yes');

    expect(mod.getTimelineVictory()).toBe(true);
    mod.getTimelineVictoryResolution();
    mod.getTimelineVictory();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(TIMELINE_VICTORY_ENV_VAR);
    expect(warn.mock.calls[0][0]).toContain('yes');
  });

  it('warns exactly once for an unset build value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, undefined);

    mod.getTimelineVictory();
    mod.getTimelineVictory();
    mod.getTimelineVictoryResolution();

    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('setTimelineVictoryOverride / resetTimelineVictoryOverride', () => {
  it('injects a value without touching the build config', () => {
    setTimelineVictoryOverride(false);

    expect(getTimelineVictory()).toBe(false);
  });

  it('lets the override win over the configured env value', async () => {
    const mod = await freshModule();
    vi.stubEnv(TIMELINE_VICTORY_ENV_VAR, 'true');

    mod.setTimelineVictoryOverride(false);
    expect(mod.getTimelineVictory()).toBe(false);

    mod.resetTimelineVictoryOverride();
    expect(mod.getTimelineVictory()).toBe(true);
  });

  it('reset returns to the build-config value', () => {
    setTimelineVictoryOverride(false);
    expect(getTimelineVictory()).toBe(false);

    resetTimelineVictoryOverride();
    expect(getTimelineVictory()).toBe(DEFAULT_TIMELINE_VICTORY);
  });

  it('passing null clears the override (alias of reset)', () => {
    setTimelineVictoryOverride(false);
    setTimelineVictoryOverride(null);

    expect(getTimelineVictory()).toBe(DEFAULT_TIMELINE_VICTORY);
  });

  it('clears the override for a non-boolean value instead of corrupting the resolver', () => {
    setTimelineVictoryOverride(false);
    expect(getTimelineVictory()).toBe(false);

    // Cast through unknown to simulate an untyped runtime caller passing garbage.
    setTimelineVictoryOverride('sneaky' as unknown as boolean);

    expect(getTimelineVictory()).toBe(DEFAULT_TIMELINE_VICTORY);
  });
});
