/**
 * 1916: The Rising — pure card-face layout metrics.
 *
 * This module is the single source of truth for the geometry of a spirit or
 * adversary card face. It is deliberately free of Phaser and of any scene
 * import so the layout can be asserted by fast unit tests: the renderer
 * consumes these constants, and the tests assert the properties that matter
 * (the enlarged 132×163 face, the art region's 140:190 portrait aspect ratio,
 * its containment inside the card, its non-overlap with the text bands, and
 * the strength badge's geometry and legible colour mapping).
 *
 * Regions use a **card-local, top-left origin** coordinate system
 * (`0…CARD_FACE_WIDTH` × `0…CARD_FACE_HEIGHT`). The renderer converts them to
 * the centre-relative coordinates Phaser containers expect via
 * {@link regionCentre}.
 *
 * Card-face composition, top to bottom (description moved to the card
 * tooltip, RISE-0MVN2CN56000P3BO):
 *
 *   accent band → portrait art region → name → dates
 *
 * with the strength badge overlaid in the top-left corner and the accent band
 * starting to its right, so the band's era positions are never covered. The
 * description (`summary`) no longer paints on the face — it lives in the card
 * tooltip — and the freed band is spent on a larger, single-line dates band.
 *
 * **Top-left badge (RISE-0MVWVW3J8003QBCX).** The badge sits in the top-left
 * corner, the one edge an overlapping stack neighbour does not cover, so a
 * covered member's strength stays readable in a fan. The `×N` count pill sits
 * directly below it, left-aligned with the badge's left edge.
 *
 * **Stack surfacing (RISE-0MVSRUEZ0009O4QG).** A stacked board card carries the
 * stack's **total** strength in that badge instead of a single-card value, plus
 * a compact `×N` count pill in {@link CARD_STACK_COUNT_REGION} directly below it
 * (`formatStackCountLabel` / `formatStackTotalLabel`), so a stack can never be
 * mistaken for one card.
 *
 * **Enlarged card size (RISE-0MVHAIMRX009TANS).** The face is rendered at
 * **132×163** logical pixels — the wider portrait format chosen by the
 * producer on 2026-10-24 (option B). The original 96:130 face caps out at
 * 114×154: its three stacked rows (adversary hand, the 2 × height shared-board
 * stack and player hand) fill the 655 px between the 9% HUD band and the
 * bottom of the 1280×720 viewport, which left the screen's side margins — over
 * half of every card row's width — unused. The wider card spends that space:
 * ≈0.810 aspect (still portrait), rows still fit with a 7% HUD band and ~5 px
 * inter-row gaps, and the name/dates bands are 38% wider.
 *
 * The original design was 96×130; every metric below is declared at that base
 * size and scaled, so a future resize stays a small change:
 *
 *   - horizontal metrics scale by `132 / 96` (1.375);
 *   - vertical metrics scale by `163 / 130` (≈1.2538);
 *   - the portrait art region scales uniformly by the **vertical** ratio (the
 *     face's binding dimension) so it keeps the canonical 140:190 portrait
 *     ratio *exactly* (52.66 × 71.47) and stays centred in the wider face. The
 *     horizontal ratio cannot apply to it: it would outgrow the vertical band
 *     between the accent band and the name band;
 *   - the three face font sizes round to whole pixels: name **12**,
 *     dates **19**, badge numeral **15**. (The 11 px summary font is gone
 *     with the description band that moved to the tooltip.)
 *
 * @module src/scenes/TheRisingCardFace
 */

import { effectiveStrength } from '../TheRisingState';

/** Width of a rendered card face, in logical pixels (132 = 96 × 1.375). */
export const CARD_FACE_WIDTH = 132;

/** Height of a rendered card face, in logical pixels (163 ≈ 130 × 1.2538). */
export const CARD_FACE_HEIGHT = 163;

/**
 * The original card-face design size every inner metric is derived from.
 *
 * Declaring the composition at this base and scaling it keeps every proportion
 * intact when {@link CARD_FACE_WIDTH}/{@link CARD_FACE_HEIGHT} change.
 */
const BASE_CARD_FACE_WIDTH = 96;
const BASE_CARD_FACE_HEIGHT = 130;

/** Horizontal scale applied to every inner card-face metric (1.375). */
export const CARD_FACE_SCALE_X = CARD_FACE_WIDTH / BASE_CARD_FACE_WIDTH;

/** Vertical scale applied to every inner card-face metric (≈1.2538). */
export const CARD_FACE_SCALE_Y = CARD_FACE_HEIGHT / BASE_CARD_FACE_HEIGHT;

/** A rectangle in card-local, top-left-origin coordinates. */
export interface CardFaceRegion {
  /** Left edge, in card-local pixels. */
  readonly x: number;
  /** Top edge, in card-local pixels. */
  readonly y: number;
  /** Width, in card-local pixels. */
  readonly width: number;
  /** Height, in card-local pixels. */
  readonly height: number;
}

/**
 * The canonical portrait aspect ratio (140 wide × 190 tall).
 *
 * Every art region must preserve this ratio so a fit-inside portrait is never
 * distorted (`public/assets/CREDITS.md`: "Canonical card art").
 */
export const PORTRAIT_ASPECT_RATIO = 140 / 190;

/** Scale a base-size region proportionally to the rendered card. */
function scaleRegion(
  base: CardFaceRegion,
  scaleX: number = CARD_FACE_SCALE_X,
  scaleY: number = CARD_FACE_SCALE_Y,
): CardFaceRegion {
  return {
    x: base.x * scaleX,
    y: base.y * scaleY,
    width: base.width * scaleX,
    height: base.height * scaleY,
  };
}

/**
 * The era timeline strip across the top of the face (at 96×130: `{23, 4, 68, 10}`).
 *
 * It starts **clear of the top-left strength badge** (base `{12, 10}` centre,
 * radius 9), because the badge is a corner stamp drawn over the face and would
 * otherwise cover the strip's leftmost era position completely — including the
 * oldest era's block (RISE-0MVPX79RN004Y01L). It keeps the same 4 px top inset
 * and 5 px right inset the full-width band had, so the face's outer margins are
 * unchanged.
 */
export const CARD_ACCENT_REGION: CardFaceRegion = scaleRegion({
  x: 23,
  y: 4,
  width: 68,
  height: 10,
});

/**
 * The dedicated portrait region — the dominant element of the face.
 *
 * At the 96×130 base it is 42 × 57 (exactly 140:190, i.e. 14:19 at 3×). Under
 * the wider 132×163 format it scales uniformly by the **vertical** ratio: the
 * horizontal ratio would push it past the name band (the wider face has 37.5%
 * more width but only 25.4% more height), so the portrait follows the face's
 * binding dimension instead — keeping the 140:190 ratio exact while staying
 * fully inside the card, clear of the accent band above and the text bands
 * below, and centred horizontally.
 */
const BASE_ART_WIDTH = 42;
const BASE_ART_HEIGHT = 57;
const SCALED_ART_WIDTH = BASE_ART_WIDTH * CARD_FACE_SCALE_Y;
const SCALED_ART_HEIGHT = BASE_ART_HEIGHT * CARD_FACE_SCALE_Y;

export const CARD_ART_REGION: CardFaceRegion = {
  x: (CARD_FACE_WIDTH - SCALED_ART_WIDTH) / 2,
  y: 16 * CARD_FACE_SCALE_Y,
  width: SCALED_ART_WIDTH,
  height: SCALED_ART_HEIGHT,
};

/** The figure-name band, immediately below the art region (base: `{4, 74, 88, 21}`). */
export const CARD_NAME_REGION: CardFaceRegion = scaleRegion({
  x: 4,
  y: 74,
  width: 88,
  height: 21,
});

/**
 * The dates band, immediately below the name.
 *
 * Occupies the band the description used to (base: `{4, 96, 88, 27}` — the
 * old 8 px dates band plus the 19 px summary band it absorbed when the
 * description moved to the tooltip, RISE-0MVN2CN56000P3BO), so the larger
 * single-line dates have room without shrinking the name band.
 */
export const CARD_DATES_REGION: CardFaceRegion = scaleRegion({
  x: 4,
  y: 96,
  width: 88,
  height: 27,
});

/** Radius of the circular strength badge, in card-local pixels (base: 9). */
export const BADGE_RADIUS = 9 * CARD_FACE_SCALE_X;

/**
 * Centre of the strength badge in card-local coordinates: the top-left corner
 * (base: `{12, 10}`).
 *
 * The badge is the mirror of the original top-right corner (base `{84, 10}`,
 * mirrored to `96 − 84 = 12`): it clears the portrait art region, so it reads
 * as a corner stamp, and it sits in the corner an overlapping stack neighbour
 * never covers (RISE-0MVWVW3J8003QBCX). The era strip starts to its right
 * ({@link CARD_ACCENT_REGION}), so the badge never hides an era position.
 */
export const BADGE_CENTRE = {
  x: 12 * CARD_FACE_SCALE_X,
  y: 10 * CARD_FACE_SCALE_Y,
} as const;

/**
 * Vertical offset of each board card from its slot centre, as a fraction of
 * the card height.
 *
 * The player's card sits `+offset` and the adversary's `-offset`, so a slot's
 * two cards span `2 × (0.5 + 0.5) = 2 × card height` about the slot centre.
 * At 0.5 the cards exactly touch: both faces stay fully readable while the
 * stack spends no vertical space on an internal gap, which is what lets the
 * widened 132×163 face fit between the two hands (RISE-0MVHAIMRX009TANS AC2).
 */
export const CARD_BOARD_STACK_OFFSET_RATIO = 0.5;

/** A legal strength value shown on a card face. */
export type StrengthValue = 1 | 2 | 3;

/**
 * Badge background colour per strength value.
 *
 * The three colours are visually distinct from one another (green / amber /
 * crimson) and are shared by spirit and adversary faces — a strength value
 * always reads the same on either side of a slot.
 */
export const BADGE_COLOURS: Readonly<Record<StrengthValue, number>> = {
  1: 0x3f7d4a,
  2: 0xb07b1e,
  3: 0x9e2f2f,
};

/**
 * Badge numeral colour per strength value (CSS hex).
 *
 * Paired with {@link BADGE_COLOURS} to keep the numeral legible: every pair
 * exceeds a 4.5:1 WCAG contrast ratio (asserted in
 * `tests/the-rising/TheRisingCardFace.test.ts`).
 */
export const BADGE_NUMERAL_COLOURS: Readonly<Record<StrengthValue, string>> = {
  1: '#ffffff',
  2: '#1a1200',
  3: '#ffffff',
};

/** Font size (px) of the figure name on the face (9 px at the base size). */
export const CARD_NAME_FONT_SIZE = Math.round(9 * CARD_FACE_SCALE_X);

/** Maximum rendered lines for the figure name (long names wrap, then clamp). */
export const CARD_NAME_MAX_LINES = 2;

/**
 * Font size (px) of the dates on the face (14 px at the base size).
 *
 * Enlarged from 7 px base / 10 px rendered to 14 px base / 19 px rendered —
 * 1.9× the previous rendered size — using the band the description vacated
 * (RISE-0MVN2CN56000P3BO AC1): the dates are what the timeline mechanic
 * hangs on, so they get the headline treatment.
 */
export const CARD_DATES_FONT_SIZE = Math.round(14 * CARD_FACE_SCALE_X);

/** Maximum rendered lines for the dates (a single dated range). */
export const CARD_DATES_MAX_LINES = 1;

/** Font size (px) of the badge numeral (11 px at the base size). */
export const BADGE_NUMERAL_FONT_SIZE = Math.round(11 * CARD_FACE_SCALE_X);

/**
 * The `×N` stack-count pill, directly below the strength badge and
 * left-aligned with it.
 *
 * A stacked board card must read as a **stack** at a glance
 * (RISE-0MVSRUEZ0009O4QG, parent AC5), so the top card carries both the
 * stack's total strength badge and this compact count pill. With the badge in
 * the top-left corner (RISE-0MVWVW3J8003QBCX) the pill sits directly below it,
 * its left edge aligned with the badge's left edge. At the 96×130 base the
 * pill is `{3, 20, 24, 11}`; scaled it is `{4.125, 25.08, 33, 13.79}` —
 * fully inside the 132×163 face, clear of the strength badge above it, of the
 * portrait art region to its right and of the dates band below it.
 */
export const CARD_STACK_COUNT_REGION: CardFaceRegion = scaleRegion({
  x: 3,
  y: 20,
  width: 24,
  height: 11,
});

/** Font size (px) of the `×N` stack-count label (8 px at the base size). */
export const CARD_STACK_COUNT_FONT_SIZE = Math.round(8 * CARD_FACE_SCALE_X);

/** Background colour of the `×N` stack-count pill (the board's deep navy). */
export const CARD_STACK_COUNT_BACKGROUND = 0x0e1320;

/** Text colour of the `×N` stack-count label (the face-off award gold). */
export const CARD_STACK_COUNT_COLOUR = '#f5c542';

/** Numeric stroke colour of the `×N` pill rim — the same gold, for Phaser shapes. */
export const CARD_STACK_COUNT_STROKE = 0xf5c542;

/**
 * The `×N` label for a stack's depth.
 *
 * The multiplication sign (U+00D7) is the conventional "how many" marker and
 * reads unambiguously at card size. A non-positive depth still renders a
 * well-formed `×0` rather than `×NaN`, so a defensive caller never paints
 * garbage on a face.
 *
 * @param depth The number of cards in the stack.
 */
export function formatStackCountLabel(depth: number): string {
  return `×${Math.max(0, Math.round(depth))}`;
}

/**
 * The numeral painted in the strength badge.
 *
 * For a one-card side this is the card's own strength; for a stacked side it is
 * the stack's **total** strength, so the badge never shows a misleading
 * single-card value (parent AC5).
 *
 * @param total The (summed) strength to display.
 */
export function formatStackTotalLabel(total: number): string {
  return String(Math.max(0, Math.round(total)));
}

/**
 * The strength a card face's badge paints for **one** card
 * (RISE-0MVXY8JUX004RBAK).
 *
 * A card that has absorbed attrition damage must never show its authored
 * strength: the badge renders the **effective** value (`authored − reduction`,
 * floored at `0`) through the one shared helper the rules and state layers use,
 * so the face, the tooltip and the face-off panel can never disagree about a
 * damaged card. An undamaged card (absent or non-positive reduction) reads its
 * authored strength unchanged, so the flag-off build is byte-identical.
 *
 * The result feeds {@link formatStackTotalLabel} and {@link badgeStrengthValue}
 * exactly as an undamaged single-card value does.
 *
 * @param authoredStrength The card's authored (roster) strength.
 * @param strengthReduction The attrition damage the card has absorbed, if any.
 */
export function cardBadgeStrength(
  authoredStrength: number,
  strengthReduction?: number,
): number {
  return effectiveStrength(authoredStrength, strengthReduction);
}

/**
 * The numeral a card face's badge paints for one card.
 *
 * The reduced value for a damaged card, the authored value otherwise, rendered
 * through the shared badge formatter so a reduced card shows (for example)
 * `1` rather than the `3` it was authored at (RISE-0MVXY8JUX004RBAK).
 *
 * @param authoredStrength The card's authored (roster) strength.
 * @param strengthReduction The attrition damage the card has absorbed, if any.
 */
export function cardBadgeLabel(
  authoredStrength: number,
  strengthReduction?: number,
): string {
  return formatStackTotalLabel(cardBadgeStrength(authoredStrength, strengthReduction));
}

/**
 * The badge colour key for a strength value.
 *
 * The badge palette is defined for the 1–3 single-card scale, while a stack's
 * total can exceed it. Values outside the scale **clamp**: a stack total of 3
 * or more reads as the maximum-threat crimson, and a non-positive value as the
 * lowest green, so a sum never indexes a missing colour.
 *
 * @param strength The (possibly summed) strength to colour.
 */
export function badgeStrengthValue(strength: number): StrengthValue {
  const clamped = Math.min(3, Math.max(1, Math.round(strength)));
  return clamped as StrengthValue;
}

/**
 * The badge numeral font size for a (possibly summed) strength value.
 *
 * The badge circle is sized for a single digit, so the numeral shrinks as the
 * displayed value gains digits — a two-digit stack total still fits inside the
 * 9-unit radius, and a three-digit one shrinks further rather than spilling
 * over the badge rim.
 *
 * @param total The strength value painted in the badge.
 */
export function badgeNumeralFontSize(total: number): number {
  const digits = formatStackTotalLabel(total).length;
  if (digits <= 2) return BADGE_NUMERAL_FONT_SIZE;
  if (digits === 3) return Math.round(BADGE_NUMERAL_FONT_SIZE * 0.75);
  return Math.round(BADGE_NUMERAL_FONT_SIZE * 0.6);
}

/**
 * The card-local centre of a region.
 *
 * The renderer adds a card-sized container centred on the card's own centre,
 * so a card-local point `(x, y)` becomes `(x - CARD_FACE_WIDTH / 2,
 * y - CARD_FACE_HEIGHT / 2)` inside its coordinate space.
 *
 * @param region A card-local region.
 * @returns The region centre in card-local coordinates.
 */
export function regionCentre(region: CardFaceRegion): { x: number; y: number } {
  return { x: region.x + region.width / 2, y: region.y + region.height / 2 };
}

/**
 * Convert a card-local point to centre-relative (container) coordinates.
 *
 * @param point A point in card-local top-left-origin coordinates.
 * @returns The same point relative to the card centre.
 */
export function toCardRelative(point: { x: number; y: number }): { x: number; y: number } {
  return { x: point.x - CARD_FACE_WIDTH / 2, y: point.y - CARD_FACE_HEIGHT / 2 };
}

/** True when a region lies fully within the card bounds. */
export function regionWithinCard(region: CardFaceRegion): boolean {
  return (
    region.x >= 0 &&
    region.y >= 0 &&
    region.x + region.width <= CARD_FACE_WIDTH &&
    region.y + region.height <= CARD_FACE_HEIGHT
  );
}

/** True when two regions overlap by a positive area (touching edges do not count). */
export function regionsOverlap(a: CardFaceRegion, b: CardFaceRegion): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** True when `width / height` preserves the canonical portrait aspect ratio. */
export function preservesPortraitAspect(width: number, height: number, tolerance = 1e-6): boolean {
  return Math.abs(width / height - PORTRAIT_ASPECT_RATIO) <= tolerance;
}

/**
 * The fit-inside scale for a source image placed in the art region.
 *
 * Never crops or stretches: the returned scale is `min(region.width/sourceWidth,
 * region.height/sourceHeight)`, so a portrait larger than the region shrinks to
 * fit and a smaller one is not enlarged beyond the region.
 *
 * @param sourceWidth The source image width, in pixels.
 * @param sourceHeight The source image height, in pixels.
 * @returns The uniform scale factor to apply to the image.
 */
export function artFitScale(sourceWidth: number, sourceHeight: number): number {
  if (sourceWidth <= 0 || sourceHeight <= 0) return 1;
  return Math.min(
    CARD_ART_REGION.width / sourceWidth,
    CARD_ART_REGION.height / sourceHeight,
  );
}

/**
 * The displayed size of a portrait placed in the art region (fit-inside).
 *
 * @param sourceWidth The source image width, in pixels.
 * @param sourceHeight The source image height, in pixels.
 */
export function artDisplaySize(
  sourceWidth: number,
  sourceHeight: number,
): { width: number; height: number } {
  const scale = artFitScale(sourceWidth, sourceHeight);
  return { width: sourceWidth * scale, height: sourceHeight * scale };
}
