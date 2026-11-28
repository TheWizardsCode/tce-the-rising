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

/** Configured values that resolve to themselves (shipped-selectable only). */
const validRawInputs: ReadonlyArray<ProgressionMechanic> = [
  'progressiveFaceOff',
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
  it('exports the single shipped mechanic', () => {
    expect(PROGRESSION_MECHANICS).toEqual(['progressiveFaceOff']);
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

  it('accepts surrounding whitespace on a valid value', () => {
    const resolution = parseProgressionMechanic('  progressiveFaceOff ');

    expect(resolution.mechanic).toBe('progressiveFaceOff');
    expect(resolution.source).toBe('configured');
    expect(resolution.diagnostic).toBeNull();
  });
});

describe('instantFaceOff retirement — no longer selectable (AC1)', () => {
  it('is absent from the shipped value list', () => {
    expect(PROGRESSION_MECHANICS as readonly string[]).not.toContain(
      'instantFaceOff',
    );
  });

  it('is still a union member and type-guard member for internal measurement code (AC3)', () => {
    // The union retains the member for internal disposal/measurement code, so
    // the type guard must still accept it; the selector gate (value list +
    // parser branch) is what rejects it, not a narrowed type guard.
    expect(isProgressionMechanic('instantFaceOff')).toBe(true);
  });

  it('resolves to progressiveFaceOff with a retirement diagnostic naming the retirement', () => {
    const resolution = parseProgressionMechanic('instantFaceOff');

    expect(resolution.mechanic).toBe('progressiveFaceOff');
    expect(resolution.source).toBe('invalid');
    expect(resolution.raw).toBe('instantFaceOff');
    // The diagnostic names the retirement, not merely an unknown value.
    expect(resolution.diagnostic).toContain('instantFaceOff');
    expect(resolution.diagnostic).toContain('retired');
    expect(resolution.diagnostic).toContain('progressiveFaceOff');
  });

  it('falls a build configured with instantFaceOff back to progressiveFaceOff with one retirement report', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'instantFaceOff');

    expect(mod.getProgressionMechanic()).toBe('progressiveFaceOff');

    const resolution = mod.getProgressionMechanicResolution();
    expect(resolution.source).toBe('invalid');
    expect(resolution.diagnostic).toContain('instantFaceOff');
    expect(resolution.diagnostic).toContain('retired');
    expect(resolution.diagnostic).toContain('progressiveFaceOff');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('the override still accepts the retained internal value (AC3)', () => {
  it('injects instantFaceOff via the override for measurement-only use', () => {
    setProgressionMechanicOverride('instantFaceOff');

    expect(getProgressionMechanic()).toBe('instantFaceOff');
  });

  it('lets the retained override win over a configured env value', async () => {
    const mod = await freshModule();
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'progressiveFaceOff');

    mod.setProgressionMechanicOverride('instantFaceOff');
    expect(mod.getProgressionMechanic()).toBe('instantFaceOff');

    mod.resetProgressionMechanicOverride();
    expect(mod.getProgressionMechanic()).toBe('progressiveFaceOff');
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

  it('resolves an unparseable string to the default, naming the valid value', () => {
    const resolution = parseProgressionMechanic('oldest-death');

    expect(resolution.mechanic).toBe(FALLBACK);
    expect(resolution.source).toBe('invalid');
    expect(resolution.raw).toBe('oldest-death');
    expect(resolution.diagnostic).toContain('progressiveFaceOff');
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
  it('accepts both union members, including the retained retired value', () => {
    // The guard covers the union, not the shipped-selectable set: the retired
    // instantFaceOff stays a member for internal measurement code, so the
    // override hooks and tooling remain type-safe. The selector gate (value
    // list + parser branch) rejects it from a shipped build.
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
  it('accepts the shipped mechanic and the retained retired value', () => {
    // Both union members resolve immediately, so measurement code that injects
    // the retired member via the override still reaches the cascade path.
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

  it('matches isProgressionMechanic for every input, since every union member is immediate', () => {
    // The two predicates must never disagree on a value in the union: every
    // member is immediate today, and the predicate keeps its own explicit
    // two-value membership so a future non-immediate mechanic fails the gate
    // instead of silently passing it.
    for (const value of ['progressiveFaceOff', 'instantFaceOff', '', 'legacyMechanic', undefined, 42]) {
      expect(isImmediateFaceOffMechanic(value)).toBe(isProgressionMechanic(value));
    }
  });
});

describe('getProgressionMechanic — build configuration (AC1, AC2)', () => {
  it('reads the env var once and returns a configured value', async () => {
    const mod = await freshModule();
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'progressiveFaceOff');

    expect(mod.getProgressionMechanic()).toBe('progressiveFaceOff');
    expect(mod.getProgressionMechanicResolution().source).toBe('configured');
  });

  it('resolves a build that sets the retired value to the shipped default (AC1)', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'instantFaceOff');

    expect(mod.getProgressionMechanic()).toBe('progressiveFaceOff');
    expect(mod.getProgressionMechanicResolution().source).toBe('invalid');
    expect(warn).toHaveBeenCalledTimes(1);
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
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'progressiveFaceOff');

    expect(mod.getProgressionMechanic()).toBe('progressiveFaceOff');
    expect(mod.getProgressionMechanicResolution().source).toBe('configured');

    // Change the configured value to a retired one: the memoised resolution
    // must not be re-read, so the source stays `configured`.
    vi.stubEnv(PROGRESSION_MECHANIC_ENV_VAR, 'instantFaceOff');
    expect(mod.getProgressionMechanic()).toBe('progressiveFaceOff');
    expect(mod.getProgressionMechanicResolution().source).toBe('configured');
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
