/**
 * TheRisingLayoutAdapter -- maps the The Rising SLL layout document to
 * game-specific anchor points and band bounds.
 *
 * The SLL document (`src/layouts/rising.layout.json`) is the single source of
 * truth for every UI position in the game: the HUD (both victory-point totals),
 * the adversary draw deck and hand, the shared 5-slot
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
import { BADGE_CENTRE, BADGE_RADIUS, CARD_FACE_HEIGHT, CARD_FACE_WIDTH } from './TheRisingCardFace';
import { BOARD_SLOT_COUNT } from '../TheRisingState';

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
    left: { x: 0.1875, y: 0.533 },
    center: { x: 0.575, y: 0.533 },
    right: { x: 0.9625, y: 0.533 },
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
 * The resolved geometry of an evenly spaced card row inside a band
 * (RISE-0MVWVW3J8003QBCX).
 *
 * This is the **one** shared row-geometry contract (parent AC1): the timeline
 * row's envelope, pitch, slot centres and the reserved end margins all derive
 * from the resolved board band here, so the placeholders, the interactive drop
 * cells and the painted cards can never drift apart. The renderer and the turn
 * controller consume these values rather than re-deriving pitch from adjacent
 * centres.
 */
export interface RisingRowGeometry {
  /** One centre per slot, left → right, on the band's centre line. */
  readonly centres: readonly PixelPoint[];
  /** Distance between adjacent slot centres (the row pitch). */
  readonly pitch: number;
  /** Left edge of the row envelope (the band's `left` anchor). */
  readonly envelopeLeft: number;
  /** Right edge of the row envelope (the band's `right` anchor). */
  readonly envelopeRight: number;
  /** Space reserved between the band's left edge and the envelope. */
  readonly marginLeft: number;
  /** Space reserved between the envelope and the band's right edge. */
  readonly marginRight: number;
}

/**
 * Compute the on-screen geometry of an evenly spaced card row inside a band.
 *
 * A band's `left`/`right` anchors mark the row envelope: `slotCount` slots
 * share the span equally, so slot 0 sits half a cell in from `left` and the
 * last slot sits half a cell in from `right`. The reserved margin at each end
 * is whatever the SLL leaves between the band's own rect and its anchors, so a
 * full-depth fanned/tilted stack on an end slot has room to spread without
 * running off the band (RISE-0MVWVW3J8003QBCX).
 *
 * This is the single geometry contract for the shared board slots, reused by
 * the renderer and the turn controller and exercised directly by tests.
 *
 * @param band      A resolved band anchor row (e.g. `board`).
 * @param slotCount Number of evenly spaced slots (clamped to at least one).
 */
export function boardRowGeometry(
  band: RisingBandLayout,
  slotCount: number,
): RisingRowGeometry {
  const count = Math.max(1, Math.floor(slotCount));
  const envelopeLeft = band.left.x;
  const envelopeRight = band.right.x;
  const span = Math.max(0, envelopeRight - envelopeLeft);
  const pitch = span / count;
  const centres: PixelPoint[] = [];
  for (let slot = 0; slot < count; slot += 1) {
    centres.push({ x: envelopeLeft + pitch * (slot + 0.5), y: band.center.y });
  }
  const boundsLeft = band.bounds.x ?? 0;
  const boundsRight = boundsLeft + (band.bounds.width ?? 0);
  return {
    centres,
    pitch,
    envelopeLeft,
    envelopeRight,
    marginLeft: envelopeLeft - boundsLeft,
    marginRight: boundsRight - envelopeRight,
  };
}

/**
 * Compute the on-screen centres of an evenly spaced card row inside a band.
 *
 * Thin wrapper over {@link boardRowGeometry}: the centres are the single
 * geometry contract the renderer, the turn controller and the tests share.
 *
 * @param band      A resolved band anchor row (e.g. `board`).
 * @param slotCount Number of evenly spaced slots (clamped to at least one).
 */
export function boardSlotCentres(
  band: RisingBandLayout,
  slotCount: number,
): PixelPoint[] {
  return boardRowGeometry(band, slotCount).centres.slice();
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

// ── Stacked-slot fan geometry (RISE-0MVSRUEZ0009O4QG) ────────
//
// A slot's side is a **stack** (RISE-0MVSRU8Y3001CZGD): several same-side cards
// sharing one slot, bottom to top. The renderer paints it as a **fan** — the
// top (most recently played) card sits at the slot centre and each card below
// it is offset horizontally, so the stack reads as overlapping cards rather
// than as one card. The geometry lives here, beside the board band maths, so
// the renderer and the animator consume one helper and the layout tests can
// pin it without Phaser.
//
// The budget is the **slot cell**: the board band's zone rect is split evenly
// across the five slots (217.6 px at the shipped 1280×720 layout), so a 132 px
// card face leaves ≈85 px of horizontal slack. The fan may spend half of that
// either side of the card centre — less a small margin — and no more: beyond
// that, deeper stacks **compress to the minimum offset** and the `×N` badge
// carries the truth, so a stack of any depth never spills into a neighbour.

/** The shipped board slot cell width in logical pixels (≈217.6 px). */
export const BOARD_SLOT_CELL_WIDTH_PX =
  (resolveZoneBounds('board').width ?? THE_RISING_VIEWPORT.width) / BOARD_SLOT_COUNT;

/**
 * Gap kept between a fanned stack's outermost card edge and its slot cell edge,
 * in logical pixels — so a fully spread fan is inside the cell, not flush with
 * it.
 */
export const BOARD_SLOT_CARD_SLACK_MARGIN_PX = 2;

/**
 * Preferred horizontal offset between adjacent fanned cards, in logical
 * pixels: a comfortable sliver of the card below (its portrait edge and frame).
 */
export const RISING_STACK_FAN_PREFERRED_OFFSET_PX = 14;

/**
 * The minimum horizontal offset a fan compresses to, in logical pixels.
 *
 * Below this the slivers would no longer read as separate cards, so the fan
 * stops spreading: deeper members collapse onto the outermost offset and the
 * `×N` badge states the depth.
 */
export const RISING_STACK_FAN_MIN_OFFSET_PX = 5;

/**
 * Each side of the horizontal slack a fan may spend around its card centre at
 * the shipped layout (≈40.8 px of the ≈85.6 px cell slack).
 */
export const RISING_STACK_FAN_MAX_SPREAD_PX = Math.max(
  0,
  (BOARD_SLOT_CELL_WIDTH_PX - CARD_FACE_WIDTH) / 2 - BOARD_SLOT_CARD_SLACK_MARGIN_PX,
);

/**
 * Overrides for {@link stackFanOffsets}.
 *
 * Every value has a shipped default; the renderer supplies the max spread
 * derived from its own resolved layout so a re-themed board recalculates the
 * budget instead of inheriting the shipped one.
 */
export interface StackFanOptions {
  /** Maximum absolute offset a member may take (half the cell slack). */
  readonly maxSpread?: number;
  /** Preferred offset between adjacent members. */
  readonly preferredOffset?: number;
  /** The offset the fan compresses to and never goes below. */
  readonly minOffset?: number;
}

/**
 * The width of one board slot **cell** — the board band's zone width split
 * evenly across the slots.
 *
 * This is deliberately wider than the on-screen distance between two slot
 * centres: the cell is the room a slot owns for its own content, which is the
 * budget a fan may legally spend.
 *
 * @param band      The resolved board band.
 * @param slotCount The number of slots the band is split across.
 */
export function boardSlotCellWidth(band: RisingBandLayout, slotCount: number): number {
  const count = Math.max(1, Math.floor(slotCount));
  const boundsWidth = band.bounds.width ?? 0;
  const width = boundsWidth > 0 ? boundsWidth : band.maxWidth;
  return width / count;
}

/**
 * The horizontal slack a slot cell offers around one card face.
 *
 * @param cellWidth The slot cell width, from {@link boardSlotCellWidth}.
 * @param cardWidth The rendered card face width (defaults to the shipped 132 px).
 */
export function boardSlotHorizontalSlack(
  cellWidth: number,
  cardWidth: number = CARD_FACE_WIDTH,
): number {
  return Math.max(0, cellWidth - cardWidth);
}

// ── Legal-target chevron anchor (RISE-0MVWNZ21U003TK8S) ─────
//
// A legal slot that already holds a card marks its cell with a target chevron
// drawn **above** the card faces. Board cards are painted half a card face
// either side of the slot centre (`CARD_BOARD_STACK_OFFSET_RATIO`), so the
// highest card the row can show — an adversary face — has its upper edge a full
// card height above the band's centre line. The shipped board band leaves only
// ~5 px between that edge and the band's own top edge, so the mark cannot float
// clear of the row: it is anchored to that edge and overlaps the card at a
// depth above it (parent constraint *Headroom*). The anchor is derived from the
// resolved band, so a re-sized or re-themed board recalculates it instead of
// inheriting a pixel position.

/** Gap, in pixels, kept between the chevron's top and the board band's top edge. */
const TARGET_CHEVRON_BAND_INSET = 1;

/**
 * The vertical centre a legal-target chevron is painted at for a board slot.
 *
 * Derived in the style of {@link boardSlotCellWidth}: from the resolved board
 * band and the card face, never from an absolute pixel position. The anchor is
 * the **upper edge of the tallest card the slot can hold** — the band's centre
 * line less one full card height — pushed down only as far as needed to keep
 * the mark inside the band when there is no headroom above it.
 *
 * The anchor is depth-independent: a stack's top member sits on the slot centre
 * upright, however deep the stack, so the tallest card face is the same one for
 * a single card and for a deep stack.
 *
 * @param band       The resolved board band.
 * @param cardHeight The rendered card face height (defaults to the shipped 163 px).
 * @param markHeight The chevron's height, so the mark is kept inside the band
 *                   (defaults to `0` — the bare card edge).
 * @returns The y the chevron is centred on, inside the band.
 */
export function targetChevronY(
  band: RisingBandLayout,
  cardHeight: number = CARD_FACE_HEIGHT,
  markHeight: number = 0,
): number {
  const bandTop = Math.max(0, band.bounds.y ?? 0);
  const bandHeight = Math.max(0, band.bounds.height ?? 0);
  const halfMark = Math.max(0, markHeight) / 2;
  const highestCardEdge = band.center.y - Math.max(0, cardHeight);
  let y = Math.max(highestCardEdge, bandTop + halfMark + TARGET_CHEVRON_BAND_INSET);
  if (bandHeight > 2 * halfMark) {
    y = Math.min(y, bandTop + bandHeight - halfMark);
  }
  return y;
}

/**
 * How far either side of its centre a fanned card may travel inside its cell.
 *
 * @param cellWidth The slot cell width, from {@link boardSlotCellWidth}.
 * @param cardWidth The rendered card face width (defaults to the shipped 132 px).
 */
export function boardSlotFanSpreadLimit(
  cellWidth: number,
  cardWidth: number = CARD_FACE_WIDTH,
): number {
  return Math.max(0, boardSlotHorizontalSlack(cellWidth, cardWidth) / 2 - BOARD_SLOT_CARD_SLACK_MARGIN_PX);
}

/**
 * The per-card horizontal offsets of a stack's fan, bottom → top.
 *
 * Index `0` is the bottom-most member and index `depth - 1` the **top** — the
 * stack's last member in play order, which sits at offset `0` (the slot centre)
 * and is painted last, so it covers the members below it. The members below fan
 * to the **left**, which keeps the stack's top card on the slot centre it landed
 * on and keeps the whole fan inside the slot cell.
 *
 * The step between adjacent members shrinks as the stack deepens (`maxSpread /
 * (depth - 1)`), never exceeding the preferred offset and never dropping below
 * the minimum offset. Once the fan is fully compressed the remaining members
 * collapse onto the outermost offset — the geometry stops growing and the `×N`
 * badge carries the depth, so an unlimited stack never overruns the cell.
 *
 * Pure and renderer-free (consumed by the renderer and the animator).
 *
 * @param depth   The stack's depth; `0` yields no offsets, `1` a single `0`.
 * @param options Optional overrides; each defaults to the shipped geometry.
 * @returns One offset per member, bottom → top, all within `[-maxSpread, 0]`.
 */
export function stackFanOffsets(depth: number, options: StackFanOptions = {}): readonly number[] {
  const count = Math.max(0, Math.floor(depth));
  if (count === 0) return [];
  if (count === 1) return [0];
  const maxSpread = Math.max(0, options.maxSpread ?? RISING_STACK_FAN_MAX_SPREAD_PX);
  const preferred = Math.max(
    1,
    options.preferredOffset ?? RISING_STACK_FAN_PREFERRED_OFFSET_PX,
  );
  const minimum = Math.min(
    preferred,
    Math.max(1, options.minOffset ?? RISING_STACK_FAN_MIN_OFFSET_PX),
  );
  const steps = count - 1;
  const step = Math.max(minimum, Math.min(preferred, maxSpread / steps));
  const offsets: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const spread = Math.min((steps - index) * step, maxSpread);
    // `spread` can be `0` for the top card; keep it a plain `0` (never `-0`).
    offsets.push(spread === 0 ? 0 : -spread);
  }
  return offsets;
}

// ── Tilted, gap-sized stack fan (RISE-0MVWVW3J8003QBCX) ─────
//
// The shipped fan spends half the slot cell's slack and never tilts, so a
// covered member's strength badge (now in the top-left corner) is hidden behind
// its neighbour. The row is spread (RISE-0MVWVW3J8003QBCX F1) and the fan is
// re-sized to the **inter-card gap** the wider row opens up, with the step
// floored at the badge's horizontal extent so a covered member's badge stays
// readable, and a small per-member tilt so the pile reads as a fanned stack.

/**
 * The gap kept between a fanned stack's outermost edge (including a tilted
 * card's corner overhang) and the neighbouring slot's card/fan, in logical
 * pixels. The fan budget is the inter-card gap minus this separation.
 */
export const RISING_STACK_FAN_SEPARATION_PX = 6;

/** The maximum tilt of a fanned board card, in degrees (parent AC3: ≤ 4°). */
export const RISING_STACK_TILT_MAX_DEGREES = 4;

/** Radians per degree, for converting the tilt limit. */
const DEGREES_TO_RADIANS = Math.PI / 180;

/**
 * The horizontal extent of the top-left strength badge from the card's left
 * edge, in logical pixels.
 *
 * Derived from the badge's own geometry ({@link BADGE_CENTRE} + its
 * {@link BADGE_RADIUS}), so relocating the badge automatically re-derives the
 * fan's step floor. On the shipped 132×163 face it is
 * `16.5 + 12.375 = 28.875 px`. A fan step at least this wide leaves a covered
 * member's top-left badge fully exposed — the floor the fan step is held to
 * while the gap budget allows (RISE-0MVWVW3J8003QBCX AC3).
 */
export const RISING_STACK_BADGE_STEP_PX = BADGE_CENTRE.x + BADGE_RADIUS;

/**
 * The inter-card gap of a spread row: the clear space between two adjacent
 * slots' card faces.
 *
 * Derived from the resolved band's pitch ({@link boardRowGeometry}) rather than
 * the slot cell, so a re-themed or re-spread board recalculates the gap.
 *
 * @param band      The resolved board band.
 * @param slotCount The number of slots the row holds.
 * @param cardWidth The rendered card face width (defaults to the shipped 132 px).
 */
export function boardSlotGap(
  band: RisingBandLayout,
  slotCount: number,
  cardWidth: number = CARD_FACE_WIDTH,
): number {
  const { pitch } = boardRowGeometry(band, slotCount);
  return Math.max(0, pitch - cardWidth);
}

/**
 * The horizontal budget a board stack's fan may spend, derived from the
 * inter-card gap minus the inter-slot separation.
 *
 * At the spread shipped geometry (pitch ≈198.4 px) the gap is ≈66.4 px, so the
 * budget is ≈60.4 px — enough to expose a three-deep stack's badges while
 * keeping clear of the neighbouring slot (parent AC3).
 *
 * @param band      The resolved board band.
 * @param slotCount The number of slots the row holds.
 * @param cardWidth The rendered card face width (defaults to the shipped 132 px).
 */
export function boardSlotFanBudget(
  band: RisingBandLayout,
  slotCount: number,
  cardWidth: number = CARD_FACE_WIDTH,
): number {
  return Math.max(0, boardSlotGap(band, slotCount, cardWidth) - RISING_STACK_FAN_SEPARATION_PX);
}

/** One member of a tilted stack fan: its horizontal offset and its tilt. */
export interface StackFanSpread {
  /** Horizontal offset from the slot centre (≤ 0: the fan opens leftward). */
  readonly offset: number;
  /** Tilt in radians (≤ 0; the top member is exactly `0`). */
  readonly angle: number;
}

/** Overrides for {@link stackFanSpreads}; every value has a shipped default. */
export interface StackFanSpreadOptions {
  /** The gap-derived fan budget (see {@link boardSlotFanBudget}). */
  readonly budget?: number;
  /** The step floor: the badge's horizontal extent from the card's left edge. */
  readonly badgeStep?: number;
  /** The absolute offset the fan compresses to and never goes below. */
  readonly minOffset?: number;
  /** The maximum per-member tilt, in degrees. */
  readonly maxAngleDegrees?: number;
}

/**
 * The per-member offsets **and tilts** of a board stack's fan, bottom → top.
 *
 * Index `0` is the bottom-most member and index `depth - 1` the **top**, which
 * sits exactly on the slot centre (`offset 0`, `angle 0`) and is painted last
 * so it covers the members below. The members below fan to the **left** (the
 * exposed sliver is the top-left badge corner) and tilt slightly, each angle
 * proportional to its horizontal offset and clamped to the tilt limit.
 *
 * The step is the badge's horizontal extent while the gap budget affords it, so
 * depths 2–3 expose every covered member's badge fully at the shipped geometry;
 * deeper stacks compress the step to the remaining budget (`budget / steps`)
 * and the `×N` pill carries the depth. The fan never exceeds the budget, so it
 * cannot overlap a neighbouring slot's card or fan (the budget already reserves
 * the inter-slot separation and the rotated-corner overhang).
 *
 * Pure and renderer-free (consumed by the renderer and the animator).
 *
 * @param depth   The stack's depth; `0` yields no members, `1` one centred.
 * @param options Optional overrides; each defaults to the shipped geometry.
 */
export function stackFanSpreads(
  depth: number,
  options: StackFanSpreadOptions = {},
): readonly StackFanSpread[] {
  const count = Math.max(0, Math.floor(depth));
  if (count === 0) return [];
  if (count === 1) return [{ offset: 0, angle: 0 }];
  const budget = Math.max(0, options.budget ?? RISING_STACK_FAN_MAX_SPREAD_PX);
  const badgeStep = Math.max(1, options.badgeStep ?? RISING_STACK_BADGE_STEP_PX);
  const minimum = Math.max(1, options.minOffset ?? RISING_STACK_FAN_MIN_OFFSET_PX);
  const maxAngle =
    Math.max(0, options.maxAngleDegrees ?? RISING_STACK_TILT_MAX_DEGREES) *
    DEGREES_TO_RADIANS;
  const steps = count - 1;
  const step = Math.max(minimum, Math.min(badgeStep, budget / steps));
  const spreads: StackFanSpread[] = [];
  for (let index = 0; index < count; index += 1) {
    const spread = Math.min((steps - index) * step, budget);
    const offset = spread === 0 ? 0 : -spread;
    const angle = budget === 0 ? 0 : (offset / budget) * maxAngle;
    spreads.push({ offset, angle: angle === 0 ? 0 : angle });
  }
  return spreads;
}
