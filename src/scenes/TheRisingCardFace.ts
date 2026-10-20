/**
 * 1916: The Rising — pure card-face layout metrics.
 *
 * This module is the single source of truth for the geometry of a spirit or
 * adversary card face. It is deliberately free of Phaser and of any scene
 * import so the layout can be asserted by fast unit tests: the renderer
 * consumes these constants, and the tests assert the properties that matter
 * (the art region's 140:190 portrait aspect ratio, its containment inside the
 * 96×130 card, its non-overlap with the text bands, and the strength badge's
 * geometry and legible colour mapping).
 *
 * Regions use a **card-local, top-left origin** coordinate system
 * (`0…CARD_FACE_WIDTH` × `0…CARD_FACE_HEIGHT`). The renderer converts them to
 * the centre-relative coordinates Phaser containers expect via
 * {@link regionCentre}.
 *
 * Card-face composition, top to bottom:
 *
 *   accent band → portrait art region → name → dates → summary
 *
 * with the strength badge overlaid in the top-right corner.
 *
 * @module src/scenes/TheRisingCardFace
 */

/** Width of a rendered card face, in logical pixels (unchanged from the deck). */
export const CARD_FACE_WIDTH = 96;

/** Height of a rendered card face, in logical pixels (unchanged from the deck). */
export const CARD_FACE_HEIGHT = 130;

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

/**
 * The era accent band across the top of the face.
 *
 * Sits below the card's 2 px border inset and leaves room for the top-right
 * strength badge to overlap it without clipping.
 */
export const CARD_ACCENT_REGION: CardFaceRegion = { x: 5, y: 4, width: 86, height: 10 };

/**
 * The dedicated portrait region — the dominant element of the face.
 *
 * 42 × 57 is exactly 140:190 (14:19 at 3×), and the region sits fully inside
 * the card, clear of the accent band above and the text bands below. It is
 * sized so the reflowed name, dates and summary still fit inside the card
 * without clipping at the smallest supported card size.
 */
export const CARD_ART_REGION: CardFaceRegion = { x: 27, y: 16, width: 42, height: 57 };

/** The figure-name band, immediately below the art region. */
export const CARD_NAME_REGION: CardFaceRegion = { x: 4, y: 74, width: 88, height: 21 };

/** The dates band, immediately below the name. */
export const CARD_DATES_REGION: CardFaceRegion = { x: 4, y: 96, width: 88, height: 8 };

/** The summary band, filling the remaining space to the bottom inset. */
export const CARD_SUMMARY_REGION: CardFaceRegion = { x: 4, y: 104, width: 88, height: 19 };

/** Radius of the circular strength badge, in card-local pixels. */
export const BADGE_RADIUS = 9;

/**
 * Centre of the strength badge in card-local coordinates: the top-right corner.
 *
 * The badge's 1…19 vertical span clears the art region (which begins at y=20)
 * while overlapping the accent band, so it reads as a corner stamp.
 */
export const BADGE_CENTRE = { x: 84, y: 10 } as const;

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

/** Font size (px) of the figure name on the face. */
export const CARD_NAME_FONT_SIZE = 9;

/** Maximum rendered lines for the figure name (long names wrap, then clamp). */
export const CARD_NAME_MAX_LINES = 2;

/** Font size (px) of the dates on the face. */
export const CARD_DATES_FONT_SIZE = 7;

/** Maximum rendered lines for the dates (a single dated range). */
export const CARD_DATES_MAX_LINES = 1;

/** Font size (px) of the summary on the face. */
export const CARD_SUMMARY_FONT_SIZE = 8;

/** Maximum rendered lines for the summary (keeps it inside the card). */
export const CARD_SUMMARY_MAX_LINES = 2;

/** Font size (px) of the badge numeral. */
export const BADGE_NUMERAL_FONT_SIZE = 11;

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
