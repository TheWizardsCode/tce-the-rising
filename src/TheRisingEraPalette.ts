/**
 * 1916: The Rising — era identity palette and timeline strip
 * (RISE-0MVPX79RN004Y01L).
 *
 * The single, Phaser-free source of truth for the era identity a card face
 * carries and for the side tint of the in-house emblems.
 *
 * The card-face rule — a timeline strip
 * -------------------------------------
 * The accent band across the top of every card face is a **timeline strip**
 * with **one consistent background** on every card of both sides: a neutral
 * slate track divided into one position per era, with the **card's own era
 * position shaded lighter**. Era identity therefore reads from *where* the
 * block sits, not from a hue — a spirit and an adversary of the same era shade
 * the same position, so a face-off reads at a glance as same-era vs same-era.
 *
 * - The strip has **one position per era**: the seven ids of {@link ERAS}, in
 *   roster order (oldest first). Position `i` is the fractional span
 *   `[i / 7, (i + 1) / 7]` of the band, so the shading never drifts out of
 *   step with the authored eras.
 * - The band's **track and dividers** ({@link RISING_ERA_BAND}) are
 *   **side-agnostic and era-agnostic**: every spirit and every adversary face
 *   paints the same slate track and the same divider ticks. The **block's
 *   position** carries the era.
 * - The **block's colour carries the side**: the era highlight is the Irish
 *   tricolour green (`#169B62`) on spirit faces and the Irish tricolour orange
 *   (`#FF883E`) on adversary faces — the same anchors the emblems use — so a
 *   card's ownership reads from the highlight while its era reads from where
 *   the highlight sits.
 * - The band is painted clear of the top-left strength badge (see
 *   `CARD_ACCENT_REGION` in `src/scenes/TheRisingCardFace.ts`), because the
 *   badge would otherwise cover the oldest era's whole position.
 * - An unknown or absent era id resolves to **no block**
 *   ({@link eraBandPosition} returns `undefined`), so the renderer still
 *   paints the full track and nothing crashes.
 *
 * The emblem rule — side tint (retained)
 * --------------------------------------
 * In-house emblems are portraits rather than the band, so they keep a per-era
 * **side tint**: a spirit emblem is tinted with its era's green and an
 * adversary emblem with its era's orange ({@link RISING_ERA_PALETTE}, consumed
 * through {@link eraCardColours}). That is what makes an emblem instantly
 * readable as "ours" or "theirs" without relying on the strip.
 *
 * - The **road-to-the-rising** tints are the Irish tricolour anchors: spirit
 *   green Pantone 347 (`#169B62`) and adversary orange Pantone 151
 *   (`#FF883E`) — exact values, pinned by unit test.
 * - An unknown or absent era id resolves to the neutral fallback shades the
 *   pre-existing emblem code used.
 * - The strength-badge palette is untouched: a strength value reads the same
 *   on both sides of a slot.
 *
 * The twelve emblem shades other than the two tricolour anchors were chosen
 * during implementation and are recorded here and in the README "Card faces
 * and strength badge" section.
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
 * One era's position on the card-face timeline strip.
 *
 * The strip divides the accent band into one equal position per era, in
 * {@link ERAS} order (oldest first), so a card's era reads from the *place*
 * its block is shaded rather than from a hue.
 */
export interface EraBandPosition {
  /** Zero-based position along the strip (0 = oldest era). */
  readonly index: number;
  /** Left edge of the position as a fraction of the band's width (0…1). */
  readonly left: number;
  /** Width of the position as a fraction of the band's width (0…1). */
  readonly width: number;
}

/**
 * The colours of the shared era strip (numeric `0xRRGGBB`, as Phaser fills).
 *
 * The track and dividers are **side-agnostic**: every spirit and every
 * adversary face paints the same slate track and the same divider ticks. The
 * era block's **position** differs by era and its **colour** differs by side.
 */
export interface EraBandPalette {
  /** Consistent background painted across every face of both sides. */
  readonly track: number;
  /** Thin divider separating adjacent era positions. */
  readonly divider: number;
  /** Era-block highlight per side — Irish tricolour green / orange. */
  readonly marker: Readonly<Record<EraCardSide, number>>;
}

/**
 * The one shared era-strip palette (numeric `0xRRGGBB`, as Phaser fills).
 *
 * A deep slate track keeps the strip visually quiet on both the spirit and
 * the adversary face. The dividers are a darker line, so the seven positions
 * are legible as divisions rather than as one continuous bar. The era block is
 * the **Irish tricolour anchor for the face's side** — green (`#169B62`) for
 * spirits, orange (`#FF883E`) for adversaries — so the highlight is instantly
 * readable as "ours" or "theirs" while its position still encodes the era.
 */
export const RISING_ERA_BAND: EraBandPalette = {
  track: 0x2f3745,
  divider: 0x141a24,
  marker: {
    spirit: 0x169b62,
    adversary: 0xff883e,
  },
};

/** Width of an era-position divider, in card-local pixels. */
export const ERA_BAND_DIVIDER_WIDTH = 1;

/** How many positions the strip carries — one per era in {@link ERAS}. */
export const ERA_BAND_SEGMENT_COUNT = ERAS.length;

/**
 * Build the strip positions from {@link ERAS}, so the two can never drift.
 *
 * Each era owns the equal span `[i / n, (i + 1) / n]` of the band; the
 * positions are contiguous and the last ends exactly at `1`.
 */
function buildEraBandPositions(): Record<string, EraBandPosition> {
  const width = 1 / ERAS.length;
  const positions: Record<string, EraBandPosition> = {};
  ERAS.forEach((era, index) => {
    positions[era.id] = { index, left: index * width, width };
  });
  return positions;
}

/**
 * The seven era positions on the timeline strip, keyed by the era ids in
 * {@link ERAS}.
 *
 * Oldest is `index` 0 at the left of the band; `road-to-the-rising` is last,
 * at the right, where the game's clock ends.
 */
export const ERA_BAND_POSITIONS: Readonly<Record<string, EraBandPosition>> =
  buildEraBandPositions();

/**
 * Resolve a card's era position on the timeline strip.
 *
 * This is the single wiring point the renderer consumes for both faces: pass
 * the card's `eraId` (from `spirit.eraId` or `adversary.eraId`) and get the
 * block's fractional span. An unknown or absent era id resolves to
 * `undefined`, which the renderer paints as the plain track — a card with a
 * foreign era id never crashes and never leaves the band unpainted.
 *
 * @param eraId The card's era id (may be unknown or absent).
 * @returns The era's strip position, or `undefined` when the era is unknown.
 */
export function eraBandPosition(eraId: string | undefined): EraBandPosition | undefined {
  return ERA_BAND_POSITIONS[eraId ?? ''];
}

/**
 * Resolve the era-block highlight colour for one side.
 *
 * The block's **position** comes from {@link eraBandPosition}; this adds the
 * side signal: the Irish tricolour green for a spirit face and the Irish
 * tricolour orange for an adversary face, for every era. The track and
 * dividers never vary — only the block's colour and position do.
 *
 * @param side Which side of the slot the card sits on.
 * @returns The era-block highlight colour for that side.
 */
export function eraBandMarker(side: EraCardSide): number {
  return RISING_ERA_BAND.marker[side];
}

/**
 * The seven era emblem tints, keyed by the era ids in {@link ERAS}.
 *
 * Spirits are green-based (darker → brighter with the era, ending in the
 * tricolour green); adversaries are orange-based by the same ramp, ending in
 * the tricolour orange. These tint the in-house emblems' gradient and its
 * shield, and are not painted on the card-face strip.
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
 * These are the exact values the pre-existing emblem generator used
 * (`0x8899aa` / `#8899aa` / `#414a55`), so an unrecognised era id keeps
 * painting an emblem (`AC5`).
 */
export const FALLBACK_ERA_COLOURS: EraCardColours = {
  numeric: 0x8899aa,
  light: '#8899aa',
  dark: '#414a55',
};

/**
 * Resolve an emblem's era tint for one side, falling back for unknown eras.
 *
 * This is the single wiring point the emblem generator (gradient and shield)
 * and the portrait placeholder consume: pass the card's `eraId` and its side
 * and get the side's exact tint, or the neutral fallback when the era is not
 * one of the seven {@link ERAS} ids. The card-face **strip** does not use this
 * — it reads {@link eraBandPosition} and {@link eraBandMarker} instead, because
 * the strip's track is shared and its block is the side's tricolour anchor.
 *
 * @param eraId The card's era id (may be unknown or absent).
 * @param side Which side of the slot the card sits on.
 * @returns The era's emblem tint for that side (or the neutral fallback).
 */
export function eraCardColours(eraId: string | undefined, side: EraCardSide): EraCardColours {
  const era = RISING_ERA_PALETTE[eraId ?? ''];
  return (era ? era[side] : FALLBACK_ERA_COLOURS) as EraCardColours;
}
