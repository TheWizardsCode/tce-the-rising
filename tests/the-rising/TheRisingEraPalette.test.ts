/**
 * 1916: The Rising — era timeline band + emblem palette unit tests
 * (RISE-0MVPX79RN004Y01L).
 *
 * Behavioural assertions on the Phaser-free era module
 * (`src/TheRisingEraPalette.ts`), the single source of truth for the era
 * identity of card faces and for the side tint of in-house emblems:
 *
 *   - the **band position model** is keyed by exactly the seven `ERAS` ids,
 *     numbered 0…6 in roster order, and divides the strip into contiguous
 *     seventh-wide positions (AC1);
 *   - the **band palette** keeps one shared track and divider set, while the
 *     era block's colour is the side's Irish tricolour anchor — green for
 *     spirits, orange for adversaries — and is lighter than the track (AC2);
 *   - every shipped spirit **and** adversary card resolves a band position
 *     from its own `eraId`, and same-era cards of either side resolve the same
 *     position, while the block's colour resolves from the side (AC2/AC6);
 *   - an unknown or absent era id resolves to no block, so the renderer still
 *     paints the track (AC5);
 *   - the **emblem palette** keeps its side tint: a spirit emblem takes the
 *     era's green and an adversary emblem the era's orange, with the
 *     `road-to-the-rising` tints the Irish tricolour anchors (AC4).
 *
 * The strength-badge palette (`BADGE_COLOURS`) is out of scope and untouched.
 */
import { describe, expect, it } from 'vitest';
import { ADVERSARIES, ERAS, SPIRITS } from '../../src/TheRisingContent';
import {
  ERA_BAND_POSITIONS,
  FALLBACK_ERA_COLOURS,
  RISING_ERA_BAND,
  RISING_ERA_PALETTE,
  eraBandMarker,
  eraBandPosition,
  eraCardColours,
  type EraCardColours,
} from '../../src/TheRisingEraPalette';

/** The seven canonical era ids, in roster order (oldest first). */
const ERA_IDS = ERAS.map((era) => era.id);

/** The Irish tricolour anchors the emblem tints keep. */
const TRICOLOUR_GREEN = { light: '#169B62', numeric: 0x169b62 };
const TRICOLOUR_ORANGE = { light: '#FF883E', numeric: 0xff883e };

/** The neutral fallback shades the emblem palette resolves unknowns to. */
const FALLBACK_NUMERIC = 0x8899aa;
const FALLBACK_LIGHT = '#8899aa';
const FALLBACK_DARK = '#414a55';

/** Relative luminance of a Phaser numeric colour, per WCAG 2.x. */
function luminance(colour: number): number {
  const channels = [
    ((colour >> 16) & 0xff) / 255,
    ((colour >> 8) & 0xff) / 255,
    (colour & 0xff) / 255,
  ];
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

describe('Era band — one position per era (AC1)', () => {
  it('models exactly the seven ERAS ids', () => {
    expect(Object.keys(ERA_BAND_POSITIONS).sort()).toEqual([...ERA_IDS].sort());
    expect(ERA_IDS).toHaveLength(7);
  });

  it('numbers the positions 0…6 in ERAS order, so the strip runs oldest first', () => {
    ERA_IDS.forEach((eraId, index) => {
      const position = eraBandPosition(eraId);
      expect(position, `missing band position for "${eraId}"`).toBeDefined();
      expect(position!.index, `${eraId} index`).toBe(index);
    });
  });

  it('puts the road-to-the-rising at the far (newest) end of the strip', () => {
    const last = eraBandPosition('road-to-the-rising')!;
    expect(last.index).toBe(ERA_IDS.length - 1);
    expect(last.left).toBeCloseTo((ERA_IDS.length - 1) / ERA_IDS.length, 10);
  });

  it('divides the strip into contiguous, equal, non-overlapping positions', () => {
    const width = 1 / ERA_IDS.length;
    ERA_IDS.forEach((eraId, index) => {
      const position = eraBandPosition(eraId)!;
      expect(position.width, `${eraId} width`).toBeCloseTo(width, 10);
      expect(position.left, `${eraId} left`).toBeCloseTo(index * width, 10);
    });
    // Position i ends exactly where position i+1 starts, and the last ends at 1.
    for (let index = 1; index < ERA_IDS.length; index += 1) {
      const previous = eraBandPosition(ERA_IDS[index - 1])!;
      const current = eraBandPosition(ERA_IDS[index])!;
      expect(previous.left + previous.width).toBeCloseTo(current.left, 10);
    }
    const last = eraBandPosition(ERA_IDS[ERA_IDS.length - 1])!;
    expect(last.left + last.width).toBeCloseTo(1, 10);
  });

  it('gives every era a distinct position on the strip', () => {
    const lefts = ERA_IDS.map((eraId) => eraBandPosition(eraId)!.left);
    expect(new Set(lefts).size).toBe(ERA_IDS.length);
  });
});

describe('Era band — shared track, side-coloured era block (AC2)', () => {
  it('exposes a shared track and divider plus a marker per side', () => {
    expect(Object.keys(RISING_ERA_BAND).sort()).toEqual(['divider', 'marker', 'track']);
    expect(Number.isInteger(RISING_ERA_BAND.track)).toBe(true);
    expect(Number.isInteger(RISING_ERA_BAND.divider)).toBe(true);
    expect(Object.keys(RISING_ERA_BAND.marker).sort()).toEqual(['adversary', 'spirit']);
    expect(Number.isInteger(RISING_ERA_BAND.marker.spirit)).toBe(true);
    expect(Number.isInteger(RISING_ERA_BAND.marker.adversary)).toBe(true);
  });

  it('colours the era block with the Irish tricolour anchors, per side', () => {
    expect(eraBandMarker('spirit')).toBe(TRICOLOUR_GREEN.numeric);
    expect(eraBandMarker('adversary')).toBe(TRICOLOUR_ORANGE.numeric);
  });

  it('shades the era block lighter than the consistent track on both sides', () => {
    for (const side of ['spirit', 'adversary'] as const) {
      expect(luminance(eraBandMarker(side)), `${side} block vs track`).toBeGreaterThan(
        luminance(RISING_ERA_BAND.track),
      );
    }
  });

  it('keeps the track and divider identical for both sides and distinct from each other', () => {
    // Track and divider are side-agnostic, so they live outside the marker map.
    expect(RISING_ERA_BAND.track).not.toBe(RISING_ERA_BAND.divider);
    expect(RISING_ERA_BAND.track).not.toBe(eraBandMarker('spirit'));
    expect(RISING_ERA_BAND.track).not.toBe(eraBandMarker('adversary'));
    expect(RISING_ERA_BAND.divider).not.toBe(eraBandMarker('spirit'));
    expect(RISING_ERA_BAND.divider).not.toBe(eraBandMarker('adversary'));
    // The two sides never share a highlight colour.
    expect(eraBandMarker('spirit')).not.toBe(eraBandMarker('adversary'));
  });

  it('keys the position model by era id alone: no per-side band variant', () => {
    for (const key of Object.keys(ERA_BAND_POSITIONS)) {
      expect(ERA_IDS, `unexpected band key "${key}"`).toContain(key);
      expect(key).not.toBe('spirit');
      expect(key).not.toBe('adversary');
    }
  });
});

describe('Era band — era-id wiring for both sides (AC2, AC6)', () => {
  it('resolves the strip position of every shipped spirit from its eraId', () => {
    expect(SPIRITS.length).toBeGreaterThan(0);
    for (const spirit of SPIRITS) {
      const position = eraBandPosition(spirit.eraId);
      expect(position, `spirit "${spirit.id}" has no band position`).toBeDefined();
      expect(position!.index, `spirit "${spirit.id}" era position`).toBe(
        ERA_IDS.indexOf(spirit.eraId),
      );
    }
  });

  it('resolves the strip position of every shipped adversary from its eraId', () => {
    expect(ADVERSARIES.length).toBeGreaterThan(0);
    for (const adversary of ADVERSARIES) {
      const position = eraBandPosition(adversary.eraId);
      expect(position, `adversary "${adversary.id}" has no band position`).toBeDefined();
      expect(position!.index, `adversary "${adversary.id}" era position`).toBe(
        ERA_IDS.indexOf(adversary.eraId),
      );
    }
  });

  it('shades a spirit and an adversary of the same era at the same position', () => {
    const eraId = 'norman-lordship';
    const spirit = SPIRITS.find((card) => card.eraId === eraId)!;
    const adversary = ADVERSARIES.find((card) => card.eraId === eraId)!;
    expect(spirit).toBeDefined();
    expect(adversary).toBeDefined();
    expect(eraBandPosition(spirit.eraId)).toEqual(eraBandPosition(adversary.eraId));
  });

  it('paints a spirit block green and an adversary block orange for every era', () => {
    for (const eraId of ERA_IDS) {
      expect(eraBandMarker('spirit'), `${eraId} spirit highlight`).toBe(
        TRICOLOUR_GREEN.numeric,
      );
      expect(eraBandMarker('adversary'), `${eraId} adversary highlight`).toBe(
        TRICOLOUR_ORANGE.numeric,
      );
      // Position is still era-driven, so the era is not lost to the side colour.
      expect(eraBandPosition(eraId)!.index).toBe(ERA_IDS.indexOf(eraId));
    }
  });
});

describe('Era band — unknown-era fallback (AC5)', () => {
  it('resolves no block for an unknown era id, so only the track is painted', () => {
    expect(eraBandPosition('not-an-era')).toBeUndefined();
    // The track survives an unknown era: it is not era-keyed at all.
    expect(RISING_ERA_BAND.track).toBeGreaterThanOrEqual(0);
  });

  it('resolves no block for an absent or empty era id', () => {
    expect(eraBandPosition(undefined)).toBeUndefined();
    expect(eraBandPosition('')).toBeUndefined();
  });
});

describe('Emblem palette — key set (AC4)', () => {
  it('is keyed by exactly the seven ERAS ids', () => {
    expect(Object.keys(RISING_ERA_PALETTE).sort()).toEqual([...ERA_IDS].sort());
  });

  it('exposes a spirit and an adversary tint for every era', () => {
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
        ).toBe(Number.parseInt(colours.light.slice(1), 16));
      }
    }
  });
});

describe('Emblem palette — retained side tint (AC4)', () => {
  it('binds the road-to-the-rising tints to the two tricolour anchors exactly', () => {
    const spirit = RISING_ERA_PALETTE['road-to-the-rising']!.spirit;
    const adversary = RISING_ERA_PALETTE['road-to-the-rising']!.adversary;
    expect(spirit.light).toBe(TRICOLOUR_GREEN.light);
    expect(spirit.numeric).toBe(TRICOLOUR_GREEN.numeric);
    expect(adversary.light).toBe(TRICOLOUR_ORANGE.light);
    expect(adversary.numeric).toBe(TRICOLOUR_ORANGE.numeric);
  });

  it('tints a spirit emblem green and an adversary emblem orange for the same era', () => {
    for (const eraId of ERA_IDS) {
      const spirit = eraCardColours(eraId, 'spirit');
      const adversary = eraCardColours(eraId, 'adversary');
      const g = Number.parseInt(spirit.light.slice(3, 5), 16);
      const r = Number.parseInt(spirit.light.slice(1, 3), 16);
      const b = Number.parseInt(spirit.light.slice(5, 7), 16);
      expect(g, `${eraId}: spirit shade is green-dominant`).toBeGreaterThan(r);
      expect(g, `${eraId}: spirit shade is green-dominant`).toBeGreaterThan(b);
      const ar = Number.parseInt(adversary.light.slice(1, 3), 16);
      const ag = Number.parseInt(adversary.light.slice(3, 5), 16);
      const ab = Number.parseInt(adversary.light.slice(5, 7), 16);
      expect(ar, `${eraId}: adversary shade is red-dominant`).toBeGreaterThan(ag);
      expect(ar, `${eraId}: adversary shade is red-dominant`).toBeGreaterThan(ab);
      // The two sides of one era never share a tint.
      expect(spirit.light, `${eraId}: sides differ`).not.toBe(adversary.light);
    }
  });

  it('keeps the neutral emblem fallback for an unknown or absent era id', () => {
    const fallback: EraCardColours = {
      numeric: FALLBACK_NUMERIC,
      light: FALLBACK_LIGHT,
      dark: FALLBACK_DARK,
    };
    expect(FALLBACK_ERA_COLOURS).toEqual(fallback);
    expect(eraCardColours('not-an-era', 'spirit')).toEqual(fallback);
    expect(eraCardColours('not-an-era', 'adversary')).toEqual(fallback);
    expect(eraCardColours(undefined, 'spirit')).toEqual(fallback);
    expect(eraCardColours('', 'adversary')).toEqual(fallback);
  });
});
