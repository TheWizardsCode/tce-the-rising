/**
 * TheRisingLayoutAdapter -- maps the The Rising SLL layout document to
 * game-specific anchor points and band bounds.
 *
 * The SLL document (`src/layouts/rising.layout.json`) is the single source of
 * truth for every UI position in the game: the HUD (both victory-point totals
 * and the Rising clock), the adversary draw deck and hand, the shared 5-slot
 * board, the player draw deck, the player hand and — the discard slice
 * (RISE-0MVLJDY46000S9I7 AC1) — each side's face-up discard pile
 * (player `discard` beside the player draw deck, `adversaryDiscard` beside
 * the adversary draw deck). Nothing in the scene/renderer layer hard-codes
 * pixel positions.
 *
 * The document is parsed and validated **at module load**; an invalid layout
 * throws immediately (fail-fast), so a broken layout can never reach a scene.
 * Anchor accessors fall back to sensible viewport-relative defaults when a zone
 * or anchor is missing, so a partially-customised layout still renders.
 *
 * The shipped anchors are derived for the enlarged 132×163 card face
 * (RISE-0MVHAIMRX009TANS, producer decision 2026-10-24): the adversary hand,
 * the shared board row and the player hand stack inside the 669.6 px left below
 * the 7% HUD band, with ~5 px inter-row gaps, while the board row seats five
 * 132 px slots inside its widened band and every row stays centred on the
 * viewport so the rows line up with one another.
 *
 * Why the bands are what they are: the card's three stacked rows need
 * `H + 2H + H = 4H` plus the gaps, so the face is height-bound (163 px is the
 * ceiling). The original 96:130 face caps out at 114×154 and used just 48% of
 * the screen width; the wider 132×163 format spends the previously empty side
 * margins instead (see `TheRisingCardFace`).
 *
 * The two draw decks share a single left-hand deck column
 * (RISE-0MVHAMUKD004NWQY): the player deck sits in the bottom-left corner,
 * level with the player hand, and the adversary deck sits at the left edge,
 * level with the adversary hand. The timeline row is centred equidistant
 * between the two hand centre lines, and the four band captions are gone
 * (their `label` anchors were removed with them).
 *
 * @module src/scenes/TheRisingLayoutAdapter
 */

import { anchorPoint, getZoneRect } from '@ui/screen-layout';
import {
  parseScreenLayoutDocument,
  type PixelPoint,
  type PixelRect,
  type ScreenLayoutDocument,
} from '@ui/screen-layout-schema';
import risingLayoutJson from '../layouts/rising.layout.json';

/** The canonical The Rising viewport used to resolve SLL anchors. */
export const THE_RISING_VIEWPORT = { width: 1280, height: 720 } as const;

/** A viewport size in logical pixels. */
export interface RisingViewport {
  readonly width: number;
  readonly height: number;
}

/**
 * Parse and validate a The Rising SLL document.
 *
 * @throws {Error} When the document fails schema validation.
 */
export function parseTheRisingLayout(document: unknown): ScreenLayoutDocument {
  const parsed = parseScreenLayoutDocument(document);
  if (!parsed.valid) {
    const first = parsed.errors[0];
    throw new Error(
      `Invalid The Rising SLL layout: ${first ? `${first.path} ${first.message}` : 'unknown parse error'}`,
    );
  }
  return parsed.layout;
}

/**
 * The validated The Rising layout document.
 *
 * Parsed at module load so an invalid layout fails fast (AC2).
 */
export const THE_RISING_LAYOUT: ScreenLayoutDocument = parseTheRisingLayout(risingLayoutJson);

/**
 * Normalized fallback anchors, used when a zone or anchor is absent from the
 * supplied layout. These mirror the shipped layout so a degraded document still
 * places UI sensibly.
 */
const FALLBACK_ANCHORS: Readonly<Record<string, Readonly<Record<string, PixelPoint>>>> = {
  hud: {
    left: { x: 0.02, y: 0.05 },
    playerVp: { x: 0.28, y: 0.05 },
    clock: { x: 0.5, y: 0.05 },
    adversaryVp: { x: 0.68, y: 0.05 },
    right: { x: 0.98, y: 0.05 },
  },
  adversaryDeck: {
    center: { x: 0.06, y: 0.1861 },
  },
  adversaryHand: {
    left: { x: 0.2265625, y: 0.1861 },
    center: { x: 0.5, y: 0.1861 },
    right: { x: 0.7734375, y: 0.1861 },
  },
  board: {
    left: { x: 0.2265625, y: 0.533 },
    center: { x: 0.5, y: 0.533 },
    right: { x: 0.7734375, y: 0.533 },
  },
  drawDeck: {
    left: { x: 0.02, y: 0.88 },
    center: { x: 0.06, y: 0.88 },
    right: { x: 0.1, y: 0.88 },
  },
  discard: {
    center: { x: 0.17, y: 0.88 },
  },
  hand: {
    left: { x: 0.2265625, y: 0.88 },
    center: { x: 0.5, y: 0.88 },
    right: { x: 0.7734375, y: 0.88 },
  },
  adversaryDiscard: {
    center: { x: 0.17, y: 0.1861 },
  },
};

function fallbackAnchor(
  zone: string,
  anchor: string,
  viewport: RisingViewport,
): PixelPoint {
  const normalized = FALLBACK_ANCHORS[zone]?.[anchor] ?? FALLBACK_ANCHORS[zone]?.center;
  if (normalized) {
    return { x: normalized.x * viewport.width, y: normalized.y * viewport.height };
  }
  return { x: viewport.width / 2, y: viewport.height / 2 };
}

/**
 * Resolve an anchor in a named zone to pixel coordinates.
 *
 * Returns a viewport-relative fallback when the zone/anchor is absent or the
 * supplied layout is malformed — never throws.
 */
export function resolveAnchor(
  zone: string,
  anchor: string,
  viewport: RisingViewport = THE_RISING_VIEWPORT,
  layout: ScreenLayoutDocument = THE_RISING_LAYOUT,
): PixelPoint {
  try {
    return anchorPoint(layout, zone, anchor, viewport, 1);
  } catch {
    return fallbackAnchor(zone, anchor, viewport);
  }
}

/**
 * Resolve a named zone's pixel rectangle.
 *
 * Falls back to a full-width band centred on the zone's default anchor when the
 * zone is missing or the layout is malformed.
 */
export function resolveZoneBounds(
  zone: string,
  viewport: RisingViewport = THE_RISING_VIEWPORT,
  layout: ScreenLayoutDocument = THE_RISING_LAYOUT,
): PixelRect {
  try {
    return getZoneRect(layout, zone, viewport, 1);
  } catch {
    const anchor = fallbackAnchor(zone, 'center', viewport);
    return {
      x: 0,
      y: Math.max(0, anchor.y - 65),
      width: viewport.width,
      height: 130,
    };
  }
}

// ── Named anchor helpers (AC2) ──────────────────────────────

/** Resolve an anchor in the HUD zone (default: `playerVp`). */
export function resolveHudAnchor(
  anchor: string = 'playerVp',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('hud', anchor, viewport);
}

/** Resolve an anchor in the player draw deck zone (default: `center`). */
export function resolveDrawDeckAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('drawDeck', anchor, viewport);
}

/** Resolve an anchor in the player discard pile zone (default: `center`). */
export function resolveDiscardAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('discard', anchor, viewport);
}

/** Resolve an anchor in the adversary draw deck zone (default: `center`). */
export function resolveAdversaryDeckAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('adversaryDeck', anchor, viewport);
}

/** Resolve an anchor in the adversary discard pile zone (default: `center`). */
export function resolveAdversaryDiscardAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('adversaryDiscard', anchor, viewport);
}

/** Resolve an anchor in the adversary hand zone (default: `center`). */
export function resolveAdversaryHandAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('adversaryHand', anchor, viewport);
}

/** Resolve an anchor in the shared board zone (default: `center`). */
export function resolveBoardAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('board', anchor, viewport);
}

/** Resolve an anchor in the hand zone (default: `center`). */
export function resolveHandAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('hand', anchor, viewport);
}

// ── Composite layout ────────────────────────────────────────

/** A horizontal band (board, hand or adversary hand) with its bounds. */
export interface RisingBandLayout {
  readonly center: PixelPoint;
  readonly left: PixelPoint;
  readonly right: PixelPoint;
  readonly bounds: PixelRect;
  /** Usable maximum row width for card compression. */
  readonly maxWidth: number;
}

/** The fully-resolved The Rising layout consumed by the renderer. */
export interface TheRisingLayout {
  readonly viewport: RisingViewport;
  readonly hud: {
    readonly left: PixelPoint;
    readonly playerVp: PixelPoint;
    readonly clock: PixelPoint;
    readonly adversaryVp: PixelPoint;
    readonly right: PixelPoint;
  };
  readonly adversaryDeck: {
    readonly center: PixelPoint;
    readonly bounds: PixelRect;
  };
  readonly adversaryDiscard: {
    readonly center: PixelPoint;
    readonly bounds: PixelRect;
  };
  readonly adversaryHand: RisingBandLayout;
  readonly board: RisingBandLayout;
  readonly drawDeck: RisingBandLayout;
  readonly discard: {
    readonly center: PixelPoint;
    readonly bounds: PixelRect;
  };
  readonly hand: RisingBandLayout;
}

function bandMaxWidth(bounds: PixelRect, viewport: RisingViewport): number {
  const width = typeof bounds.width === 'number' && bounds.width > 0 ? bounds.width : viewport.width;
  return width * 0.96;
}

function buildBand(
  zone: string,
  viewport: RisingViewport,
  layout: ScreenLayoutDocument,
): RisingBandLayout {
  const bounds = resolveZoneBounds(zone, viewport, layout);
  return {
    center: resolveAnchor(zone, 'center', viewport, layout),
    left: resolveAnchor(zone, 'left', viewport, layout),
    right: resolveAnchor(zone, 'right', viewport, layout),
    bounds,
    maxWidth: bandMaxWidth(bounds, viewport),
  };
}

/**
 * Compute the on-screen centres of an evenly spaced card row inside a band.
 *
 * A band's `left`/`right` anchors mark the row envelope: `slotCount` slots
 * share the span equally, so slot 0 sits half a cell in from `left` and the
 * last slot sits half a cell in from `right`. This is the single geometry
 * contract for the shared board slots, reused by the renderer and exercised
 * directly by tests.
 *
 * @param band      A resolved band anchor row (e.g. `board`).
 * @param slotCount Number of evenly spaced slots (clamped to at least one).
 */
export function boardSlotCentres(
  band: RisingBandLayout,
  slotCount: number,
): PixelPoint[] {
  const count = Math.max(1, Math.floor(slotCount));
  const span = Math.max(1, band.right.x - band.left.x);
  const centres: PixelPoint[] = [];
  for (let slot = 0; slot < count; slot += 1) {
    const position = count === 1 ? 0.5 : (slot + 0.5) / count;
    centres.push({ x: band.left.x + span * position, y: band.center.y });
  }
  return centres;
}

/**
 * Build the fully-resolved The Rising layout from a validated SLL document.
 *
 * Defaults to the shipped layout and the canonical 1280×720 viewport; callers
 * may supply an alternative document (e.g. a game-scoped override) or viewport.
 */
export function createTheRisingLayout(
  layout: ScreenLayoutDocument = THE_RISING_LAYOUT,
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): TheRisingLayout {
  return {
    viewport: { width: viewport.width, height: viewport.height },
    hud: {
      left: resolveAnchor('hud', 'left', viewport, layout),
      playerVp: resolveAnchor('hud', 'playerVp', viewport, layout),
      clock: resolveAnchor('hud', 'clock', viewport, layout),
      adversaryVp: resolveAnchor('hud', 'adversaryVp', viewport, layout),
      right: resolveAnchor('hud', 'right', viewport, layout),
    },
    adversaryDeck: {
      center: resolveAnchor('adversaryDeck', 'center', viewport, layout),
      bounds: resolveZoneBounds('adversaryDeck', viewport, layout),
    },
    adversaryDiscard: {
      center: resolveAnchor('adversaryDiscard', 'center', viewport, layout),
      bounds: resolveZoneBounds('adversaryDiscard', viewport, layout),
    },
    adversaryHand: buildBand('adversaryHand', viewport, layout),
    board: buildBand('board', viewport, layout),
    drawDeck: buildBand('drawDeck', viewport, layout),
    discard: {
      center: resolveAnchor('discard', 'center', viewport, layout),
      bounds: resolveZoneBounds('discard', viewport, layout),
    },
    hand: buildBand('hand', viewport, layout),
  };
}
