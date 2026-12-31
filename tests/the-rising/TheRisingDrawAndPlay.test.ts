/**
 * 1916: The Rising — resolver unit tests for the draw-and-play flag (RISE-0MX1UI45L004EXKN).
 *
 * These tests exercise the resolver contract in isolation — every spec is a
 * pure function call — so no `import.meta.env` hackery is needed beyond the
 * injected override. The resolver is the single source of truth for the
 * `VITE_RISING_DRAW_AND_PLAY` flag; the rules, adversary and state read it
 * through {@link getDrawAndPlay}.
 *
 * @module tests/the-rising/TheRisingDrawAndPlay
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DRAW_AND_PLAY,
  getDrawAndPlay,
  getDrawAndPlayResolution,
  parseDrawAndPlay,
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
  DRAW_AND_PLAY_ENV_VAR,
} from '../../src/TheRisingDrawAndPlay';

describe('TheRisingDrawAndPlay', () => {
  // --- Constants -----------------------------------------------------------

  describe('constants', () => {
    it('exports DRAW_AND_PLAY_ENV_VAR as the Vite-prefixed variable name', () => {
      expect(DRAW_AND_PLAY_ENV_VAR).toBe('VITE_RISING_DRAW_AND_PLAY');
    });

    it('exports DEFAULT_DRAW_AND_PLAY as true', () => {
      expect(DEFAULT_DRAW_AND_PLAY).toBe(true);
    });
  });

  // --- parseDrawAndPlay -----------------------------------------------------

  describe('parseDrawAndPlay', () => {
    it('resolves a configured "true" (lowercase)', () => {
      const result = parseDrawAndPlay('true');
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('configured');
      expect(result.raw).toBe('true');
      expect(result.diagnostic).toBeNull();
    });

    it('resolves a configured "false" (lowercase)', () => {
      const result = parseDrawAndPlay('false');
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('configured');
      expect(result.raw).toBe('false');
      expect(result.diagnostic).toBeNull();
    });

    it('resolves a configured "TRUE" (uppercase)', () => {
      const result = parseDrawAndPlay('TRUE');
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('configured');
    });

    it('resolves a configured "FALSE" (uppercase)', () => {
      const result = parseDrawAndPlay('FALSE');
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('configured');
    });

    it('trims whitespace before matching', () => {
      expect(parseDrawAndPlay('  true  ').enabled).toBe(true);
      expect(parseDrawAndPlay('  false  ').enabled).toBe(false);
    });

    it('resolves undefined as the default (on)', () => {
      const result = parseDrawAndPlay(undefined);
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('unset');
      expect(result.diagnostic).toContain('is not set');
      expect(result.diagnostic).toContain('defaulting to on');
    });

    it('resolves null as the default (on)', () => {
      const result = parseDrawAndPlay(null);
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('unset');
    });

    it('resolves a blank string as the default (on)', () => {
      const result = parseDrawAndPlay('');
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('empty');
      expect(result.diagnostic).toContain('is blank');
    });

    it('resolves a whitespace-only string as the default (on)', () => {
      const result = parseDrawAndPlay('   ');
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('empty');
    });

    it('resolves an unaccepted string as the default (on) with diagnostic', () => {
      const result = parseDrawAndPlay('yes');
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('invalid');
      expect(result.diagnostic).toContain('unaccepted flag value');
      expect(result.diagnostic).toContain('Expected "true" or "false"');
    });

    it('resolves a numeric value as the default (on) with diagnostic', () => {
      const result = parseDrawAndPlay(42);
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('invalid');
      expect(result.diagnostic).toContain('must be "true" or "false"');
    });

    it('never throws on any input', () => {
      const inputs = [
        undefined, null, '', '   ', 'true', 'false',
        'TRUE', 'False', 'yes', 'no', 0, 1, 42,
        {}, [], true, false,
      ];
      for (const input of inputs) {
        expect(() => parseDrawAndPlay(input)).not.toThrow();
      }
    });
  });

  // --- getDrawAndPlay (override + memoisation) ------------------------------

  describe('getDrawAndPlay', () => {
    afterEach(() => {
      resetDrawAndPlayOverride();
    });

    it('returns the injected override when set to true', () => {
      setDrawAndPlayOverride(true);
      expect(getDrawAndPlay()).toBe(true);
    });

    it('returns the injected override when set to false', () => {
      setDrawAndPlayOverride(false);
      expect(getDrawAndPlay()).toBe(false);
    });

    it('returns true when no override is set (default on)', () => {
      // No override set — the default is on.
      expect(getDrawAndPlay()).toBe(true);
    });

    it('clears the override when resetDrawAndPlayOverride is called', () => {
      setDrawAndPlayOverride(false);
      expect(getDrawAndPlay()).toBe(false);
      resetDrawAndPlayOverride();
      expect(getDrawAndPlay()).toBe(true);
    });

    it('rejects a non-boolean override by clearing it', () => {
      setDrawAndPlayOverride(null as unknown as boolean);
      expect(getDrawAndPlay()).toBe(true);
    });
  });

  // --- getDrawAndPlayResolution (memoisation) -------------------------------

  describe('getDrawAndPlayResolution', () => {
    it('returns consistent results across repeated calls', () => {
      const r1 = getDrawAndPlayResolution();
      const r2 = getDrawAndPlayResolution();
      // Same object reference — memoisation means no recomputation.
      expect(r1).toBe(r2);
    });
  });

  // --- Integration: override flows through getDrawAndPlay --------------------

  describe('override integration', () => {
    afterEach(() => {
      resetDrawAndPlayOverride();
    });

    it('getDrawAndPlay reflects the override, bypassing the resolver', () => {
      // With the override, the resolver is never consulted.
      setDrawAndPlayOverride(true);
      expect(getDrawAndPlay()).toBe(true);

      setDrawAndPlayOverride(false);
      expect(getDrawAndPlay()).toBe(false);
    });
  });
});
