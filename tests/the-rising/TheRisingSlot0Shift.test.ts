/**
 * 1916: The Rising — resolver unit tests for the slot-0 shift flag
 * (RISE-0MWJ8JZVX0044AOT, parent RISE-0MWIFXXKK003NUJ1).
 *
 * These tests exercise the resolver contract in isolation — every spec is a
 * pure function call — so no `import.meta.env` hackery is needed beyond the
 * injected override. The resolver is the single source of truth for the
 * `VITE_RISING_SLOT0_SHIFT` flag; the rules, adversary and state read it
 * through {@link getSlot0Shift}.
 *
 * @module tests/the-rising/TheRisingSlot0Shift
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SLOT0_SHIFT,
  getSlot0Shift,
  getSlot0ShiftResolution,
  parseSlot0Shift,
  resetSlot0ShiftOverride,
  setSlot0ShiftOverride,
  SLOT0_SHIFT_ENV_VAR,
} from '../../src/TheRisingSlot0Shift';

describe('TheRisingSlot0Shift', () => {
  // --- Constants -----------------------------------------------------------

  describe('constants', () => {
    it('exports SLOT0_SHIFT_ENV_VAR as the Vite-prefixed variable name', () => {
      expect(SLOT0_SHIFT_ENV_VAR).toBe('VITE_RISING_SLOT0_SHIFT');
    });

    it('exports DEFAULT_SLOT0_SHIFT as false', () => {
      expect(DEFAULT_SLOT0_SHIFT).toBe(false);
    });
  });

  // --- parseSlot0Shift -----------------------------------------------------

  describe('parseSlot0Shift', () => {
    it('resolves a configured "true" (lowercase)', () => {
      const result = parseSlot0Shift('true');
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('configured');
      expect(result.raw).toBe('true');
      expect(result.diagnostic).toBeNull();
    });

    it('resolves a configured "false" (lowercase)', () => {
      const result = parseSlot0Shift('false');
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('configured');
      expect(result.raw).toBe('false');
      expect(result.diagnostic).toBeNull();
    });

    it('resolves a configured "TRUE" (uppercase)', () => {
      const result = parseSlot0Shift('TRUE');
      expect(result.enabled).toBe(true);
      expect(result.source).toBe('configured');
    });

    it('resolves a configured "FALSE" (uppercase)', () => {
      const result = parseSlot0Shift('FALSE');
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('configured');
    });

    it('trims whitespace before matching', () => {
      expect(parseSlot0Shift('  true  ').enabled).toBe(true);
      expect(parseSlot0Shift('  false  ').enabled).toBe(false);
    });

    it('resolves undefined as the default (off)', () => {
      const result = parseSlot0Shift(undefined);
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('unset');
      expect(result.diagnostic).toContain('is not set');
      expect(result.diagnostic).toContain('defaulting to off');
    });

    it('resolves null as the default (off)', () => {
      const result = parseSlot0Shift(null);
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('unset');
    });

    it('resolves a blank string as the default (off)', () => {
      const result = parseSlot0Shift('');
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('empty');
      expect(result.diagnostic).toContain('is blank');
    });

    it('resolves a whitespace-only string as the default (off)', () => {
      const result = parseSlot0Shift('   ');
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('empty');
    });

    it('resolves an unaccepted string as the default (off)', () => {
      const result = parseSlot0Shift('yes');
      expect(result.enabled).toBe(false);
      expect(result.source).toBe('invalid');
      expect(result.diagnostic).toContain('unaccepted flag value');
      expect(result.diagnostic).toContain('Expected "true" or "false"');
    });

    it('resolves a numeric value as the default (off) with diagnostic', () => {
      const result = parseSlot0Shift(42);
      expect(result.enabled).toBe(false);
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
        expect(() => parseSlot0Shift(input)).not.toThrow();
      }
    });
  });

  // --- getSlot0Shift (override + memoisation) ------------------------------

  describe('getSlot0Shift', () => {
    afterEach(() => {
      resetSlot0ShiftOverride();
    });

    it('returns the injected override when set to true', () => {
      setSlot0ShiftOverride(true);
      expect(getSlot0Shift()).toBe(true);
    });

    it('returns the injected override when set to false', () => {
      setSlot0ShiftOverride(false);
      expect(getSlot0Shift()).toBe(false);
    });

    it('returns false when the override is set to false (default)', () => {
      // No override set — the default is off.
      expect(getSlot0Shift()).toBe(false);
    });

    it('clears the override when resetSlot0ShiftOverride is called', () => {
      setSlot0ShiftOverride(true);
      expect(getSlot0Shift()).toBe(true);
      resetSlot0ShiftOverride();
      expect(getSlot0Shift()).toBe(false);
    });

    it('rejects a non-boolean override by clearing it', () => {
      setSlot0ShiftOverride(null as unknown as boolean);
      expect(getSlot0Shift()).toBe(false);
    });
  });

  // --- getSlot0ShiftResolution (memoisation) -------------------------------

  describe('getSlot0ShiftResolution', () => {
    it('returns consistent results across repeated calls', () => {
      const r1 = getSlot0ShiftResolution();
      const r2 = getSlot0ShiftResolution();
      // Same object reference — memoisation means no recomputation.
      expect(r1).toBe(r2);
    });
  });

  // --- Integration: override flows through getSlot0Shift --------------------

  describe('override integration', () => {
    afterEach(() => {
      resetSlot0ShiftOverride();
    });

    it('getSlot0Shift reflects the override, bypassing the resolver', () => {
      // With the override, the resolver is never consulted.
      setSlot0ShiftOverride(true);
      expect(getSlot0Shift()).toBe(true);

      setSlot0ShiftOverride(false);
      expect(getSlot0Shift()).toBe(false);
    });
  });
});
