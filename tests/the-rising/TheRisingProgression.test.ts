import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROGRESSION_MECHANIC,
  PROGRESSION_MECHANIC_ENV_VAR,
  PROGRESSION_MECHANICS,
  type ProgressionMechanic,
  getProgressionMechanic,
  isImmediateFaceOffMechanic,
  isProgressionMechanic,
  parseProgressionMechanic,
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

/** Every resolution of an absent/blank/unparseable value falls back here. */
const FALLBACK = DEFAULT_PROGRESSION_MECHANIC;

afterEach(() => {
  resetProgressionMechanicOverride();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

/**
 * Re-import the module after `vi.resetModules()`, so a test observes a fresh
 * read of the build configuration (Vite env) instead of the memoised value.
 */
async function freshModule(): Promise<typeof import('../../src/TheRisingProgression')> {
  vi.resetModules();
  return import('../../src/TheRisingProgression');
}

/** The configured values, each resolving to itself. */
const validRawInputs: ReadonlyArray<ProgressionMechanic> = [
  'progressiveFaceOff',
  'instantFaceOff',
];

/** Inputs that must never throw: all resolve to the default with a diagnostic. */
const unparseableInputs: ReadonlyArray<unknown> = [
  '',
  '   ',
  'LegacyMechanic',
  'legacy',
  'progressive_face_off',
  null,
  42,
  true,
  ['legacyMechanic'],
  { mechanic: 'instantFaceOff' },
  Symbol('progression'),
  () => 'instantFaceOff',
  'legacyMechanic',
];

describe('TheRisingProgression — exposed contract (AC1)', () => {
  it('exports the two surviving members of the mechanic union', () => {
    expect(PROGRESSION_MECHANICS).toEqual([
      'progressiveFaceOff',
      'instantFaceOff',
    ]);
  });

  it('defaults to progressiveFaceOff and honours the documented env var name', () => {
    expect(FALLBACK).toBe('progressiveFaceOff');
    expect(PROGRESSION_MECHANIC_ENV_VAR).toBe(
      'VITE_RISING_PROGRESSION_MECHANIC',
    );
    expect(validRawInputs).toContain(FALLBACK);
  });
});

describe('parseProgressionMechanic — valid values', () => {
  it.each(validRawInputs)('resolves "%s" to itself as configured', (raw) => {
    const resolution = parseProgressionMechanic(raw);

    expect(resolution.mechanic).toBe(raw);
    expect(resolution.source).toBe('configured');
    expect(resolution.raw).toBe(raw);
    expect(resolution.diagnostic).toBeNull();
  });

  it('accepts the third mechanic but keeps progressiveFaceOff as the default', () => {
    const instant = parseProgressionMechanic('instantFaceOff');

    expect(instant.mechanic).toBe('instantFaceOff');
    expect(instant.source).toBe('configured');
    expect(instant.diagnostic).toBeNull();
    expect(DEFAULT_PROGRESSION_MECHANIC).toBe('progressiveFaceOff');
  });

  it('accepts surrounding whitespace on a valid value', () => {
    const resolution = parseProgressionMechanic('  progressiveFaceOff ');

    expect(resolution.mechanic).toBe('progressiveFaceOff');
    expect(resolution.source).toBe('configured');
    expect(resolution.diagnostic).toBeNull();
  });
});

describe('a retired mechanic value (AC7)', () => {
  it('is not a union member or a value-list entry', () => {
    // The retirement is pinned structurally: the union holds exactly the two
    // shipped mechanics (the first test above), so any retired name is rejected
    // by the type and by the runtime guard alike. A generic retired name stands
    // in for the removed mechanic's own identifier because RISE-0MVPY83CA00335W3
    // AC6 requires that literal to be absent from every test; the parser rejects
    // any non-member string through the same branch, so the coverage is
    // identical.
    const retired = 'legacyMechanic';
    expect(PROGRESSION_MECHANICS as readonly string[]).not.toContain(retired);
    expect(isProgressionMechanic(retired)).toBe(false);
    const resolution = parseProgressionMechanic(retired);
    expect(resolution.source).toBe('invalid');
    expect(resolution.mechanic).toBe('progressiveFaceOff');
    expect(resolution.diagnostic).toContain(retired);
  });

  it('falls a build configured with a retired value back to progressiveFaceOff with one diagnostic', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'legacyMechanic');

    expect(mod.getProgressionMechanic()).toBe('progressiveFaceOff');

    const resolution = mod.getProgressionMechanicResolution();
    expect(resolution.source).toBe('invalid');
    expect(resolution.diagnostic).toContain('legacyMechanic');
    expect(resolution.diagnostic).toContain('progressiveFaceOff');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('parseProgressionMechanic — defaults and diagnostics (AC4)', () => {
  it('resolves an unset value to the default with a diagnostic, never throwing', () => {
    const resolution = parseProgressionMechanic(undefined);

    expect(resolution.mechanic).toBe(FALLBACK);
    expect(resolution.source).toBe('unset');
    expect(resolution.diagnostic).not.toBeNull();
    expect(resolution.diagnostic).toContain(PROGRESSION_MECHANIC_ENV_VAR);
  });

  it('resolves blank input to the default with a diagnostic, never throwing', () => {
    for (const raw of ['', '   ', '\t\n']) {
      const resolution = parseProgressionMechanic(raw);

      expect(resolution.mechanic).toBe(FALLBACK);
      expect(resolution.source).toBe('empty');
      expect(resolution.diagnostic).not.toBeNull();
    }
  });

  it('resolves an unparseable string to the default, naming both valid values', () => {
    const resolution = parseProgressionMechanic('oldest-death');

    expect(resolution.mechanic).toBe(FALLBACK);
    expect(resolution.source).toBe('invalid');
    expect(resolution.raw).toBe('oldest-death');
    expect(resolution.diagnostic).toContain('progressiveFaceOff');
    expect(resolution.diagnostic).toContain('instantFaceOff');
    expect(resolution.diagnostic).toContain(PROGRESSION_MECHANIC_ENV_VAR);
  });

  it('never throws on unparseable or non-string inputs and always reports the default', () => {
    for (const raw of unparseableInputs) {
      let resolution: ReturnType<typeof parseProgressionMechanic>;
      expect(() => {
        resolution = parseProgressionMechanic(raw);
      }).not.toThrow();

      expect(resolution!.mechanic).toBe(FALLBACK);
      expect(resolution!.diagnostic).not.toBeNull();
    }
  });

  it('is pure: repeated calls with the same input give the same result', () => {
    const first = parseProgressionMechanic('LegacyMechanic');
    const second = parseProgressionMechanic('LegacyMechanic');

    expect(second).toEqual(first);
  });
});

describe('isProgressionMechanic — type guard', () => {
  it('accepts exactly the two members of the union', () => {
    expect(isProgressionMechanic('progressiveFaceOff')).toBe(true);
    expect(isProgressionMechanic('instantFaceOff')).toBe(true);
  });

  it('rejects anything else, including the default for blank input', () => {
    expect(isProgressionMechanic('')).toBe(false);
    expect(isProgressionMechanic('legacyMechanic')).toBe(false);
    expect(isProgressionMechanic('LegacyMechanic')).toBe(false);
    expect(isProgressionMechanic(undefined)).toBe(false);
    expect(isProgressionMechanic(42)).toBe(false);
  });
});

describe('isImmediateFaceOffMechanic — every immediate resolution gate reads one predicate (RISE-0MVS96P6U005WXSM AC1)', () => {
  it('accepts both shipped mechanics, which both resolve immediately', () => {
    expect(isImmediateFaceOffMechanic('progressiveFaceOff')).toBe(true);
    expect(isImmediateFaceOffMechanic('instantFaceOff')).toBe(true);
  });

  it('rejects a retired non-immediate mechanic and any other value', () => {
    // No literal of the retired clock mechanic appears anywhere (its item's
    // AC6), so a generic non-immediate name stands in: the predicate must not
    // widen silently to a value that does not resolve immediately.
    const retired = 'legacyMechanic';
    expect(isImmediateFaceOffMechanic(retired)).toBe(false);
    expect(isImmediateFaceOffMechanic('')).toBe(false);
    expect(isImmediateFaceOffMechanic(undefined)).toBe(false);
    expect(isImmediateFaceOffMechanic(42)).toBe(false);
  });

  it('matches isProgressionMechanic for every input, since both shipped mechanics are immediate', () => {
    // The two predicates must never disagree on a value the parser accepts:
    // every known mechanic is immediate today, and the predicate keeps its own
    // explicit two-value membership so a future non-immediate mechanic fails
    // the gate instead of silently passing it.
    for (const value of ['progressiveFaceOff', 'instantFaceOff', '', 'legacyMechanic', undefined, 42]) {
      expect(isImmediateFaceOffMechanic(value)).toBe(isProgressionMechanic(value));
    }
  });
});

describe('getProgressionMechanic — build configuration (AC1, AC2)', () => {
  it('reads the env var once and returns a configured value', async () => {
    const mod = await freshModule();
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'instantFaceOff');

    expect(mod.getProgressionMechanic()).toBe('instantFaceOff');
    expect(mod.getProgressionMechanicResolution().source).toBe('configured');
  });

  it('resolves the second mechanic through the env read point', async () => {
    const mod = await freshModule();
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'instantFaceOff');

    expect(mod.getProgressionMechanic()).toBe('instantFaceOff');
    expect(mod.getProgressionMechanicResolution().source).toBe('configured');
  });

  it('falls back to the default when the env var is unset', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, undefined);

    expect(mod.getProgressionMechanic()).toBe(FALLBACK);
    expect(mod.getProgressionMechanicResolution().source).toBe('unset');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('caches the build-config read: later env changes are not re-read', async () => {
    const mod = await freshModule();
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'instantFaceOff');

    expect(mod.getProgressionMechanic()).toBe('instantFaceOff');
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'progressiveFaceOff');
    expect(mod.getProgressionMechanic()).toBe('instantFaceOff');
  });
});

describe('progression mechanic diagnostics — reported once (AC4)', () => {
  it('warns exactly once for an invalid build value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'bogus-mechanic');

    mod.getProgressionMechanic();
    mod.getProgressionMechanicResolution();
    mod.getProgressionMechanic();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(PROGRESSION_MECHANIC_ENV_VAR);
  });

  it('warns exactly once for an unset build value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, undefined);

    mod.getProgressionMechanic();
    mod.getProgressionMechanic();

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('emits no diagnostic for a valid configured value', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'progressiveFaceOff');

    mod.getProgressionMechanic();

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('setProgressionMechanicOverride / resetProgressionMechanicOverride (AC3)', () => {
  it('injects a mechanic without touching the build config', () => {
    setProgressionMechanicOverride('instantFaceOff');

    expect(getProgressionMechanic()).toBe('instantFaceOff');
  });

  it('lets the override win over a configured env value', async () => {
    const mod = await freshModule();
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'progressiveFaceOff');

    mod.setProgressionMechanicOverride('instantFaceOff');
    expect(mod.getProgressionMechanic()).toBe('instantFaceOff');

    mod.resetProgressionMechanicOverride();
    expect(mod.getProgressionMechanic()).toBe('progressiveFaceOff');
  });

  it('reset returns to the build-config value', () => {
    setProgressionMechanicOverride('instantFaceOff');
    expect(getProgressionMechanic()).toBe('instantFaceOff');

    resetProgressionMechanicOverride();
    expect(getProgressionMechanic()).toBe(FALLBACK);
  });

  it('passing null clears the override (alias of reset)', () => {
    setProgressionMechanicOverride('instantFaceOff');
    setProgressionMechanicOverride(null);

    expect(getProgressionMechanic()).toBe(FALLBACK);
  });

  it('clears the override for a non-union value instead of corrupting the resolver', () => {
    setProgressionMechanicOverride('instantFaceOff');
    expect(getProgressionMechanic()).toBe('instantFaceOff');

    // Cast through unknown to simulate an untyped runtime caller passing garbage.
    setProgressionMechanicOverride('sneaky' as ProgressionMechanic);

    expect(getProgressionMechanic()).toBe(FALLBACK);
  });
});
