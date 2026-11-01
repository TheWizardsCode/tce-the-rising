/**
 * 1916: The Rising — era colour palette (RISE-0MVPX79RN004Y01L).
 *
 * The single, Phaser-free source of truth for the era colour identity of card
 * faces. The visual identity rule: **spirits are green by era, adversaries are
 * orange by era** — a face-off reads at a glance as same-era vs same-era, and
 * an era's chapter identity is visible on the card face.
 *
 * Rule and anchors
 * ----------------
 * - Every era id in {@link ERAS} maps to a **spirit** (green) and an
 *   **adversary** (orange) colour. Each colour ships in the numeric
 *   (0xRRGGBB) form the Phaser renderer fills the accent band with and the
 *   CSS-hex `light`/`dark` pair the emblem generator paints its gradient
 *   with, so the two consumers never drift apart again.
 * - The seven green shades step darker → brighter with the era, and the seven
 *   orange shades likewise, so the palette reads as one coherent family per
 *   side (each shade is pairwise-distinct — asserted in
 *   `tests/the-rising/TheRisingEraPalette.test.ts`).
 * - The **road-to-the-rising** shades are the Irish tricolour anchors: spirit
 *   green Pantone 347 (`#169B62`) and adversary orange Pantone 151
 *   (`#FF883E`) — exact values, pinned by unit test (AC2/AC3).
 * - An unknown or absent era id resolves to the neutral fallback shades the
 *   pre-existing renderer/emblem code used (`#8899aa` / `#414a55`), so a
 *   card with a foreign era id still paints a band (AC5).
 * - The strength-badge palette is untouched: a strength value reads the same
 *   on both sides of a slot.
 *
 * The remaining twelve shades (all but the two tricolour anchors) were chosen
 * during implementation per the work item's open-question default and may be
 * adjusted by the producer after a screenshot; they are recorded here and in
 * the README "Card faces and strength badge" section.
 *
 * @module TheRisingEraPalette
 */

import { ERAS } from './TheRisingContent';

/** Which side of a slot a card belongs to. */
export type EraCardSide = 'spirit' | 'adversary';

/**
 * One side's era colour in both forms consumers need.
 *
 * - `numeric` — the 0xRRGGBB integer the Phaser renderer fills the accent
 *   band with (always equal to `parseInt(light, 16)`).
 * - `light` / `dark` — the CSS hex stops of the emblem's vertical gradient
 *   (`light` also equals the band colour).
 */
export interface EraCardColours {
  readonly numeric: number;
  readonly light: string;
  readonly dark: string;
}

/** The two sides' colours for one era. */
export interface EraSidePalette {
  readonly spirit: EraCardColours;
  readonly adversary: EraCardColours;
}

/**
 * The seven era palettes, keyed by the era ids in {@link ERAS}.
 *
 * Spirits are green-based (darker → brighter with the era, ending in the
 * tricolour green); adversaries are orange-based by the same ramp, ending in
 * the tricolour orange.
 */
export const RISING_ERA_PALETTE: Readonly<Record<string, EraSidePalette>> = {
  'norman-lordship': {
    spirit: { numeric: 0x1a3d2a, light: '#1A3D2A', dark: '#0E2116' },
    adversary: { numeric: 0x6b3418, light: '#6B3418', dark: '#36190B' },
  },
  'gaelic-resurgence': {
    spirit: { numeric: 0x1c4a33, light: '#1C4A33', dark: '#0E281B' },
    adversary: { numeric: 0x7e3e1d, light: '#7E3E1D', dark: '#3E1E0D' },
  },
  'plantation-cromwell': {
    spirit: { numeric: 0x1f593d, light: '#1F593D', dark: '#103020' },
    adversary: { numeric: 0x924a23, light: '#924A23', dark: '#482410' },
  },
  'penal-united-irishmen': {
    spirit: { numeric: 0x226947, light: '#226947', dark: '#123826' },
    adversary: { numeric: 0xa65729, light: '#A65729', dark: '#522A14' },
  },
  'union-emancipation-famine': {
    spirit: { numeric: 0x267b52, light: '#267B52', dark: '#14422C' },
    adversary: { numeric: 0xbb6530, light: '#BB6530', dark: '#5C3118' },
  },
  'fenians-land-war-home-rule': {
    spirit: { numeric: 0x2a8e5d, light: '#2A8E5D', dark: '#164C32' },
    adversary: { numeric: 0xcf7337, light: '#CF7337', dark: '#67391C' },
  },
  'road-to-the-rising': {
    spirit: { numeric: 0x169b62, light: '#169B62', dark: '#0B4C31' },
    adversary: { numeric: 0xff883e, light: '#FF883E', dark: '#7E421F' },
  },
};

/**
 * Neutral fallback shades for an unknown or absent era id.
 *
 * These are the exact values the pre-existing renderer and emblem generator
 * used (`0x8899aa` / `#8899aa` / `#414a55`), so an unrecognised era id keeps
 * painting a band on both faces (AC5).
 */
export const FALLBACK_ERA_COLOURS: EraCardColours = {
  numeric: 0x8899aa,
  light: '#8899aa',
  dark: '#414a55',
};

/**
 * Resolve a card's era colour for one side, falling back for unknown eras.
 *
 * This is the single wiring point the renderer (accent band) and the emblem
 * generator (gradient) consume: pass the card's `eraId` and its side and get
 * the side's exact palette entry, or the neutral fallback when the era is not
 * one of the seven {@link ERAS} ids.
 *
 * @param eraId The card's era id (may be unknown or absent).
 * @param side Which side of the slot the card sits on.
 * @returns The era's colour for that side (or the neutral fallback).
 */
export function eraCardColours(eraId: string | undefined, side: EraCardSide): EraCardColours {
  const era = RISING_ERA_PALETTE[eraId ?? ''];
  return (era ? era[side] : FALLBACK_ERA_COLOURS) as EraCardColours;
}
