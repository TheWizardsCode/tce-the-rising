/**
 * 1916: The Rising — era palette unit tests (RISE-0MVPX79RN004Y01L).
 *
 * Behavioural assertions on the Phaser-free era palette module
 * (`src/TheRisingEraPalette.ts`), the single source of truth for the era
 * colour identity of spirit and adversary card faces:
 *
 *   - the palette is keyed by exactly the seven `ERAS` ids, each exposing a
 *     spirit (green) and an adversary (orange) colour in the numeric form the
 *     renderer needs and the CSS-hex light/dark pair the emblem generator
 *     needs (AC1);
 *   - the seven spirit greens are pairwise distinct, with the
 *     `road-to-the-rising` shade the Irish tricolour green (Pantone 347,
 *     `#169B62`) exactly (AC2);
 *   - the seven adversary oranges are pairwise distinct, with the
 *     `road-to-the-rising` shade the Irish tricolour orange (Pantone 151,
 *     `#FF883E`) exactly (AC3);
 *   - the band-colour resolver wires a card's `eraId` to its side palette for
 *     both spirit and adversary faces (AC6);
 *   - the emblem palette resolver is side-aware: the same era tints a spirit
 *     emblem green and an adversary emblem orange (AC4/AC6);
 *   - an unknown or absent era id resolves to the existing neutral fallback on
 *     both sides (AC5).
 *
 * The strength-badge palette (`BADGE_COLOURS`) is out of scope and untouched.
 */
import { describe, expect, it } from 'vitest';
import { ERAS } from '../../src/TheRisingContent';
import {
  FALLBACK_ERA_COLOURS,
  RISING_ERA_PALETTE,
  eraCardColours,
  type EraCardColours,
} from '../../src/TheRisingEraPalette';

/** The seven canonical era ids, in roster order. */
const ERA_IDS = ERAS.map((era) => era.id);

/** The Irish tricolour anchors required by the description. */
const TRICOLOUR_GREEN = { light: '#169B62', numeric: 0x169b62 };
const TRICOLOUR_ORANGE = { light: '#FF883E', numeric: 0xff883e };

/** The neutral fallback shades the pre-existing code resolved unknowns to. */
const FALLBACK_NUMERIC = 0x8899aa;
const FALLBACK_LIGHT = '#8899aa';
const FALLBACK_DARK = '#414a55';

/** Parse a `#rrggbb` hex into its 0xRRGGBB numeric form (mirrors `parseInt`). */
function numericOf(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}

describe('Era palette — key set (AC1)', () => {
  it('is keyed by exactly the seven ERAS ids', () => {
    expect(Object.keys(RISING_ERA_PALETTE).sort()).toEqual([...ERA_IDS].sort());
  });

  it('exposes a spirit and an adversary colour for every era', () => {
    for (const eraId of ERA_IDS) {
      const entry = RISING_ERA_PALETTE[eraId];
      expect(entry, `missing palette entry for "${eraId}"`).toBeDefined();
      expect(entry!.spirit).toBeDefined();
      expect(entry!.adversary).toBeDefined();
    }
  });

  it('keeps the numeric and CSS-hex forms in lockstep within every entry', () => {
    for (const [eraId, entry] of Object.entries(RISING_ERA_PALETTE)) {
      for (const side of ['spirit', 'adversary'] as const) {
        const colours = entry[side];
        expect(
          colours.numeric,
          `${eraId}/${side}: numeric must equal parseInt(light, 16)`,
        ).toBe(numericOf(colours.light));
      }
    }
  });
});

describe('Era palette — spirit greens (AC2)', () => {
  const greens = ERA_IDS.map((eraId) => ({
    eraId,
    colours: RISING_ERA_PALETTE[eraId]!.spirit,
  }));

  it('binds the road-to-the-rising shade to the tricolour green exactly', () => {
    const colours = RISING_ERA_PALETTE['road-to-the-rising']!.spirit;
    expect(colours.light).toBe(TRICOLOUR_GREEN.light);
    expect(colours.numeric).toBe(TRICOLOUR_GREEN.numeric);
  });

  it('provides seven pairwise-distinct shades', () => {
    const hexes = greens.map(({ colours }) => colours.light);
    expect(new Set(hexes).size).toBe(7);
    // Pairwise on the numeric form too, since the renderer paints with it.
    const numerics = greens.map(({ colours }) => colours.numeric);
    expect(new Set(numerics).size).toBe(7);
  });
});

describe('Era palette — adversary oranges (AC3)', () => {
  const oranges = ERA_IDS.map((eraId) => ({
    eraId,
    colours: RISING_ERA_PALETTE[eraId]!.adversary,
  }));

  it('binds the road-to-the-rising shade to the tricolour orange exactly', () => {
    const colours = RISING_ERA_PALETTE['road-to-the-rising']!.adversary;
    expect(colours.light).toBe(TRICOLOUR_ORANGE.light);
    expect(colours.numeric).toBe(TRICOLOUR_ORANGE.numeric);
  });

  it('provides seven pairwise-distinct shades', () => {
    const hexes = oranges.map(({ colours }) => colours.light);
    expect(new Set(hexes).size).toBe(7);
    const numerics = oranges.map(({ colours }) => colours.numeric);
    expect(new Set(numerics).size).toBe(7);
  });
});

describe('Band colour resolver — era wiring (AC6)', () => {
  it('resolves each spirit eraId to its green band colour', () => {
    for (const eraId of ERA_IDS) {
      const expected = RISING_ERA_PALETTE[eraId]!.spirit;
      expect(eraCardColours(eraId, 'spirit')).toEqual(expected);
      expect(eraCardColours(eraId, 'spirit').numeric).toBe(expected.numeric);
    }
  });

  it('resolves each adversary eraId to its orange band colour', () => {
    for (const eraId of ERA_IDS) {
      const expected = RISING_ERA_PALETTE[eraId]!.adversary;
      expect(eraCardColours(eraId, 'adversary')).toEqual(expected);
      expect(eraCardColours(eraId, 'adversary').numeric).toBe(expected.numeric);
    }
  });

  it('never paints the two sides of a slot with the same band colour', () => {
    for (const eraId of ERA_IDS) {
      const spirit = eraCardColours(eraId, 'spirit');
      const adversary = eraCardColours(eraId, 'adversary');
      expect(spirit.light, `${eraId}: spirit and adversary differ`).not.toBe(
        adversary.light,
      );
    }
  });
});

describe('Emblem palette resolver — side awareness (AC4, AC6)', () => {
  it('tints a spirit emblem green and an adversary emblem orange for the same era', () => {
    for (const eraId of ERA_IDS) {
      const spirit = eraCardColours(eraId, 'spirit');
      const adversary = eraCardColours(eraId, 'adversary');
      // A "green" read sensibly: G is the dominant channel in the spirit hex.
      const g = Number.parseInt(spirit.light.slice(3, 5), 16);
      const r = Number.parseInt(spirit.light.slice(1, 3), 16);
      const b = Number.parseInt(spirit.light.slice(5, 7), 16);
      expect(g, `${eraId}: spirit shade is green-dominant`).toBeGreaterThan(r);
      expect(g, `${eraId}: spirit shade is green-dominant`).toBeGreaterThan(b);
      // An "orange" read: R is the dominant channel in the adversary hex.
      const ar = Number.parseInt(adversary.light.slice(1, 3), 16);
      const ag = Number.parseInt(adversary.light.slice(3, 5), 16);
      const ab = Number.parseInt(adversary.light.slice(5, 7), 16);
      expect(ar, `${eraId}: adversary shade is red-dominant`).toBeGreaterThan(ag);
      expect(ar, `${eraId}: adversary shade is red-dominant`).toBeGreaterThan(ab);
    }
  });
});

describe('Era palette — unknown era fallback (AC5)', () => {
  it('keeps the neutral fallback for an unknown era id on both sides', () => {
    const fallback: EraCardColours = {
      numeric: FALLBACK_NUMERIC,
      light: FALLBACK_LIGHT,
      dark: FALLBACK_DARK,
    };
    expect(FALLBACK_ERA_COLOURS).toEqual(fallback);
    expect(eraCardColours('not-an-era', 'spirit')).toEqual(fallback);
    expect(eraCardColours('not-an-era', 'adversary')).toEqual(fallback);
  });

  it('keeps the neutral fallback for an absent era id on both sides', () => {
    const fallback: EraCardColours = {
      numeric: FALLBACK_NUMERIC,
      light: FALLBACK_LIGHT,
      dark: FALLBACK_DARK,
    };
    expect(eraCardColours(undefined, 'spirit')).toEqual(fallback);
    expect(eraCardColours(undefined, 'adversary')).toEqual(fallback);
    expect(eraCardColours('', 'spirit')).toEqual(fallback);
  });
});
