/**
 * 1916: The Rising — resolver unit tests for the turn-draw flag
 * (RISE-0MXN5P0XO000UKQ0).
 *
 * The flag is the single source of truth for the turn-draw ruleset a build
 * plays: on (the default) the turn opens with the draw already done and an
 * End turn pass is available; off plays today's manual-draw, no-button
 * ruleset. Every spec here exercises the resolver in isolation — pure parser
 * calls plus one memoised build-config read — so the module's contract is
 * locked before any rules slice reads it.
 *
 * @module tests/the-rising/TheRisingTurnDraw
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TURN_DRAW,
  TURN_DRAW_ENV_VAR,
  getTurnDraw,
  parseTurnDraw,
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';

afterEach(() => {
  resetTurnDrawOverride();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

/**
 * Re-import the module after `vi.resetModules()`, so a test observes a fresh
 * build-configuration read instead of the memoised value.
 */
async function freshModule(): Promise<
  typeof import('../../src/TheRisingTurnDraw')
> {
  vi.resetModules();
  return import('../../src/TheRisingTurnDraw');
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
 * on-by-default value with a diagnostic naming the accepted values.
 */
const unacceptedRawInputs: ReadonlyArray<unknown> = [
  '0',
  '1',
  'on',
  'off',
  'yes',
  'no',
  'maybe',
  'draw',
  'turn-draw',
  42,
  0,
  1,
  -1,
  NaN,
  true,
  false,
  {},
  [],
  ['true'],
];

/**
 * Inputs that are valid parse inputs but not representable by `it.each`'s
 * title serialiser (BigInt, symbols, non-serialisable objects), so they are
 * exercised in the never-throws specs instead.
 */
const unserialisableRawInputs: ReadonlyArray<unknown> = [
  Symbol('sym'),
  () => 'true',
  10n,
];

describe('TheRisingTurnDraw — exposed contract (AC1)', () => {
  it('exports TURN_DRAW_ENV_VAR as the Vite-prefixed variable name', () => {
    expect(TURN_DRAW_ENV_VAR).toBe('VITE_RISING_TURN_DRAW');
  });

  it('exports DEFAULT_TURN_DRAW as true (the turn-draw ruleset is shipped)', () => {
    expect(DEFAULT_TURN_DRAW).toBe(true);
  });

  it('reads on when the variable is unset (the shipped default)', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TURN_DRAW_ENV_VAR, undefined);

    expect(mod.getTurnDraw()).toBe(true);
    expect(mod.getTurnDrawResolution().source).toBe('unset');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('parseTurnDraw — parser truth table (AC2)', () => {
  it.each(configuredOn)('resolves %j to on as configured', (raw) => {
    const resolution = parseTurnDraw(raw);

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
      // a deliberately manual-draw build never logs a warning.
      const resolution = parseTurnDraw(raw);

      expect(resolution.enabled).toBe(false);
      expect(resolution.source).toBe('configured');
      expect(resolution.raw).toBe(raw);
      expect(resolution.diagnostic).toBeNull();
    },
  );

  it('resolves undefined as on (unset) with a diagnostic', () => {
    const resolution = parseTurnDraw(undefined);

    expect(resolution.enabled).toBe(true);
    expect(resolution.source).toBe('unset');
    expect(resolution.raw).toBeUndefined();
    expect(resolution.diagnostic).toContain(TURN_DRAW_ENV_VAR);
    expect(resolution.diagnostic).toContain('is not set');
    expect(resolution.diagnostic).toContain('defaulting to on');
  });

  it('resolves null as on (unset) with a diagnostic', () => {
    const resolution = parseTurnDraw(null);

    expect(resolution.enabled).toBe(true);
    expect(resolution.source).toBe('unset');
    expect(resolution.diagnostic).not.toBeNull();
  });

  it.each(['', '   ', '\t\n'])('resolves %j as on (empty) with a diagnostic', (raw) => {
    const resolution = parseTurnDraw(raw);

    expect(resolution.enabled).toBe(true);
    expect(resolution.source).toBe('empty');
    expect(resolution.raw).toBe(raw);
    expect(resolution.diagnostic).toContain('is blank');
  });

  it.each(unacceptedRawInputs)(
    'resolves %j as on (invalid), naming the accepted values',
    (raw) => {
      const resolution = parseTurnDraw(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('invalid');
      expect(resolution.diagnostic).toContain(TURN_DRAW_ENV_VAR);
      expect(resolution.diagnostic).toContain('"true"');
      expect(resolution.diagnostic).toContain('"false"');
    },
  );

  it('never throws on any input', () => {
    const inputs: ReadonlyArray<unknown> = [
      ...unacceptedRawInputs,
      ...unserialisableRawInputs,
      ...configuredOn,
      ...configuredOff,
      undefined,
      null,
    ];

    for (const input of inputs) {
      expect(() => parseTurnDraw(input)).not.toThrow();
    }
  });

  it('resolves non-serialisable inputs (symbol, function, BigInt) as on (invalid)', () => {
    for (const raw of unserialisableRawInputs) {
      const resolution = parseTurnDraw(raw);

      expect(resolution.enabled).toBe(true);
      expect(resolution.source).toBe('invalid');
      expect(resolution.diagnostic).toContain(TURN_DRAW_ENV_VAR);
    }
  });

  it('never renders a hostile value in a way that throws', () => {
    const hostile = {
      toString(): string {
        throw new Error('hostile toString');
      },
    };
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;

    expect(() => parseTurnDraw(hostile)).not.toThrow();
    expect(() => parseTurnDraw(circular)).not.toThrow();
    expect(() => parseTurnDraw(() => 'true')).not.toThrow();
  });

  it('is pure: repeated calls with the same input give the same result', () => {
    expect(parseTurnDraw('yes')).toEqual(parseTurnDraw('yes'));
    expect(parseTurnDraw(' false ')).toEqual(parseTurnDraw(' false '));
    expect(parseTurnDraw(undefined)).toEqual(parseTurnDraw(undefined));
  });

  it('never mutates its input', () => {
    const mutable = [' true ', 'false', 'maybe'];
    const snapshot = [...mutable];

    parseTurnDraw(mutable[0]);
    parseTurnDraw(mutable[1]);
    parseTurnDraw(mutable[2]);

    expect(mutable).toEqual(snapshot);
  });

  it('reports the raw value verbatim, never normalised away', () => {
    const raw = '  FaLsE  ';
    const resolution = parseTurnDraw(raw);

    expect(resolution.raw).toBe(raw);
    expect(resolution.enabled).toBe(false);
  });
});

describe('getTurnDraw — build configuration (AC2)', () => {
  it('reads a configured "true" as on', async () => {
    const mod = await freshModule();
    vi.stubEnv(TURN_DRAW_ENV_VAR, 'true');

    expect(mod.getTurnDraw()).toBe(true);
    expect(mod.getTurnDrawResolution().source).toBe('configured');
  });

  it('reads a configured "false" as off (the manual-draw ruleset)', async () => {
    const mod = await freshModule();
    vi.stubEnv(TURN_DRAW_ENV_VAR, 'false');

    expect(mod.getTurnDraw()).toBe(false);
    expect(mod.getTurnDrawResolution().source).toBe('configured');
  });

  it('reads a configured "false" without logging a diagnostic', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TURN_DRAW_ENV_VAR, 'false');

    expect(mod.getTurnDraw()).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('resolves blank input to on with one diagnostic', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TURN_DRAW_ENV_VAR, '   ');

    expect(mod.getTurnDraw()).toBe(true);
    expect(mod.getTurnDrawResolution().source).toBe('empty');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('resolves an unrecognised value to on with one diagnostic', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TURN_DRAW_ENV_VAR, 'perhaps');

    expect(mod.getTurnDraw()).toBe(true);
    expect(mod.getTurnDrawResolution().source).toBe('invalid');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('reports the fallback diagnostic at most once, however many callers ask', async () => {
    const mod = await freshModule();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv(TURN_DRAW_ENV_VAR, 'perhaps');

    mod.getTurnDraw();
    mod.getTurnDraw();
    mod.getTurnDrawResolution();
    mod.getTurnDraw();

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('reads the build configuration exactly once (memoised resolution)', async () => {
    const mod = await freshModule();
    vi.stubEnv(TURN_DRAW_ENV_VAR, 'false');

    const first = mod.getTurnDrawResolution();
    const second = mod.getTurnDrawResolution();

    // Same object reference — the read is memoised, not recomputed.
    expect(first).toBe(second);
  });
});

describe('setTurnDrawOverride / resetTurnDrawOverride — test seam (AC5)', () => {
  it('returns the injected override when set to true', () => {
    setTurnDrawOverride(true);
    expect(getTurnDraw()).toBe(true);
  });

  it('returns the injected override when set to false', () => {
    setTurnDrawOverride(false);
    expect(getTurnDraw()).toBe(false);
  });

  it('returns the default (on) when no override is set', () => {
    expect(getTurnDraw()).toBe(DEFAULT_TURN_DRAW);
  });

  it('clears the override when resetTurnDrawOverride is called', () => {
    setTurnDrawOverride(false);
    expect(getTurnDraw()).toBe(false);

    resetTurnDrawOverride();
    expect(getTurnDraw()).toBe(true);
  });

  it('ignores a non-boolean override rather than corrupting the resolver', () => {
    setTurnDrawOverride('false' as unknown as boolean);
    expect(getTurnDraw()).toBe(true);

    setTurnDrawOverride(null as unknown as boolean);
    expect(getTurnDraw()).toBe(true);
  });

  it('leaves the memoised build resolution untouched', async () => {
    const mod = await freshModule();
    vi.stubEnv(TURN_DRAW_ENV_VAR, 'false');
    expect(mod.getTurnDrawResolution().enabled).toBe(false);

    mod.setTurnDrawOverride(true);
    expect(mod.getTurnDraw()).toBe(true);
    expect(mod.getTurnDrawResolution().enabled).toBe(false);

    mod.resetTurnDrawOverride();
    expect(mod.getTurnDraw()).toBe(false);
  });
});