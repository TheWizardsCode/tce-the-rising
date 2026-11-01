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
import { CARD_FACE_WIDTH } from './TheRisingCardFace';
import { BOARD_SLOT_COUNT, HAND_CAP } from '../TheRisingState';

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

// ── Hand fan geometry and read-out (RISE-0MVTTFYF900241LO) ──
//
// The player and adversary hands render as **fans** through the shared core
// `HandView` (this item's AC1): overlapping spacing (a ~36 px step against the
// 132 px face), configured from the resolved hand band — never hard-coded
// screen positions. The geometry lives here, beside {@link stackFanOffsets}, so
// the renderer and the unit tests consume one Phaser-free helper.
//
// **Capacity template.** The fan is computed for the fixed {@link HAND_CAP}
// slot row (the `maxSlots` template the renderer passes to `HandView`), so a
// slot's resting x/y never depends on how many cards are currently held:
// adding a card fills the next template slot instead of re-centring the row
// (stability requirement, AC1). Each card keeps a visible sliver equal to the
// step, so no card is ever completely covered; the {@link handReadout} and the
// raise-on-hover/selection surface the count, the summed strength and the
// covered faces (AC2/AC3).
//
// **Arc and tilt stay model options, not shipped defaults.** The helper can
// add a shallow arc and a few degrees of per-card tilt, but the resolved bands
// leave no room for them: the adversary row has ~2 px of headroom below the
// HUD and the player row's ~5 px clearances above the board and below the
// viewport are smaller than the ~10 px the arc+tilt would need (the smoke
// suite pins the flat fit). The renderer therefore ships the flat fan; a theme
// with a taller band can opt in via the overrides below.

/** Preferred px between adjacent hand-fan card centres (≈27% of the 132 px face). */
export const RISING_HAND_FAN_PREFERRED_STEP_PX = 36;

/**
 * The narrowest step the fan may compress to, in logical pixels.
 *
 * Below this the sliver stops reading as a card edge (and the strength badge
 * of the card below is unreadable even when raised), so the fan clamps here
 * instead of compressing further; a band too narrow for even this step reports
 * `fits: false` and the read-out carries the truth.
 */
export const RISING_HAND_FAN_MIN_STEP_PX = 24;

/** Arc radius (px) of the hand fan's shallow edge lift (a model option). */
export const RISING_HAND_FAN_ARC_RADIUS_PX = 400;

/** Maximum per-card tilt of the hand fan, in degrees (a model option). */
export const RISING_HAND_FAN_MAX_TILT_DEGREES = 3;

/** Overrides for {@link handFanGeometry}. */
export interface HandFanOptions {
  /** Rendered card face width (defaults to the shipped 132 px). */
  readonly cardWidth?: number;
  /** The capacity template (max slots); defaults to {@link HAND_CAP}. */
  readonly capacity?: number;
  /** Preferred step between adjacent centres; defaults to the shipped 36 px. */
  readonly preferredStep?: number;
  /** The step the fan clamps to at a too-narrow band; defaults to 24 px. */
  readonly minStep?: number;
  /** Arc radius of the fan's lift (0 = flat). */
  readonly arcRadius?: number;
  /** Maximum per-card tilt, in degrees (0 = untilted). */
  readonly maxTiltDegrees?: number;
  /** Band centre override (defaults to the band's own centre). */
  readonly centreX?: number;
  /** Usable max row width override (defaults to the band's `maxWidth`). */
  readonly maxWidth?: number;
}

/** One card's resting slot inside the fan (card-centre coordinates). */
export interface HandFanSlot {
  /** Card centre x, in scene pixels. */
  readonly x: number;
  /** Card centre y (the shallow arc lifts inner slots above the base line). */
  readonly y: number;
  /** Per-card tilt in degrees (positive = clockwise, matching `HandView`). */
  readonly rotationDegrees: number;
}

/** The fully-resolved hand fan. */
export interface HandFanGeometry {
  /** The capacity template size (fixed slot count; {@link HAND_CAP} by default). */
  readonly capacity: number;
  /** Horizontal step between adjacent card centres, in px. */
  readonly step: number;
  /** The visible sliver every covered card keeps, equal to {@link step}. */
  readonly sliver: number;
  /** Arc radius used by the fan's lift, in px (0 = flat). */
  readonly arcRadius: number;
  /** Maximum per-card tilt, in degrees (0 = untilted). */
  readonly maxTiltDegrees: number;
  /** Edge-to-edge width of the full capacity fan, in px. */
  readonly spanWidth: number;
  /** Fan centre x (the band centre the row is centred on). */
  readonly centreX: number;
  /** The leftmost card's left edge x. */
  readonly leftEdgeX: number;
  /** The rightmost card's right edge x. */
  readonly rightEdgeX: number;
  /** The band's base y the fan lifts from. */
  readonly baseY: number;
  /** True when the full fan fits the band's usable width at its min sliver. */
  readonly fits: boolean;
  /** One slot per capacity position, in template (left → right) order. */
  readonly slots: readonly HandFanSlot[];
}

/**
 * Compute the hand fan's capacity template from a resolved hand band.
 *
 * Pure and renderer-free (consumed by the renderer and the layout tests). The
 * result is a function of the band and the capacity only — never of the
 * current hand size — which is precisely what the stability contract needs:
 * the same hand state always paints the same fan and adding a card never
 * re-centres it (AC1).
 *
 * The step starts at the preferred 36 px and only shrinks when the band's
 * usable width cannot seat the full capacity row at that step; it never drops
 * below {@link RISING_HAND_FAN_MIN_STEP_PX} (the minimum sliver), and a band
 * narrower than that reports `fits: false` instead of producing an unreadable
 * overlap.
 *
 * @param band    A resolved hand band (`hand` or `adversaryHand`).
 * @param options Optional overrides; the arc and tilt default to the flat
 *                shipped fan's model values (see the note above).
 */
export function handFanGeometry(
  band: RisingBandLayout,
  options: HandFanOptions = {},
): HandFanGeometry {
  const capacity = Math.max(1, Math.floor(options.capacity ?? HAND_CAP));
  const cardWidth = Math.max(1, options.cardWidth ?? CARD_FACE_WIDTH);
  const preferred = Math.max(1, options.preferredStep ?? RISING_HAND_FAN_PREFERRED_STEP_PX);
  const minStep = Math.min(preferred, Math.max(1, options.minStep ?? RISING_HAND_FAN_MIN_STEP_PX));
  const arcRadius = Math.max(0, options.arcRadius ?? RISING_HAND_FAN_ARC_RADIUS_PX);
  const maxTiltDegrees = Math.max(0, options.maxTiltDegrees ?? RISING_HAND_FAN_MAX_TILT_DEGREES);
  const centreX = options.centreX ?? band.center.x;
  const maxWidth = Math.max(1, options.maxWidth ?? band.maxWidth);

  const available = Math.max(0, maxWidth - cardWidth);
  const wanted = capacity > 1 ? Math.min(preferred, available / (capacity - 1)) : preferred;
  const step = capacity > 1 ? Math.max(minStep, wanted) : preferred;

  const spanWidth = cardWidth + (capacity - 1) * step;
  const leftEdgeX = centreX - spanWidth / 2;
  const rightEdgeX = centreX + spanWidth / 2;
  const baseY = band.center.y;

  // The arc/rotation span matches `HandView`'s own derivation from the fixed
  // capacity template (`core/src/ui/HandView.ts` `_computeRowPositions`): the
  // arc is centred on the row and its half-span is half the centre-to-centre
  // distance between the outermost slots.
  const halfSpan = Math.max((capacity - 1) * step, 1) / 2;
  const arcCentreX = centreX;

  const slots: HandFanSlot[] = [];
  for (let index = 0; index < capacity; index += 1) {
    const x = leftEdgeX + cardWidth / 2 + index * step;
    const normalized = capacity > 1 ? (x - arcCentreX) / halfSpan : 0;
    const offsetY = (1 - normalized * normalized) * halfSpan * halfSpan * 0.5;
    const lift = arcRadius > 0 ? offsetY / arcRadius : 0;
    const tilt = maxTiltDegrees * normalized;
    slots.push({
      x,
      y: baseY - lift,
      // Keep a zero tilt a plain `0` (never `-0`), matching `stackFanOffsets`.
      rotationDegrees: tilt === 0 ? 0 : tilt,
    });
  }

  return {
    capacity,
    step,
    sliver: step,
    arcRadius,
    maxTiltDegrees,
    spanWidth,
    centreX,
    leftEdgeX,
    rightEdgeX,
    baseY,
    fits: spanWidth <= maxWidth + 0.001,
    slots,
  };
}

// ── Hand read-out view model (AC3) ──────────────────────────

/** A hand card as the read-out needs it (strength only). */
export interface HandReadoutCard {
  readonly strength: number;
}

/** The hand read-out view model: count, summed strength and its label. */
export interface HandReadout {
  /** Cards currently in hand. */
  readonly count: number;
  /** Sum of the hand's card strengths (a planning aid, AC A2). */
  readonly totalStrength: number;
  /** The rendered label. */
  readonly label: string;
}

/**
 * Compute the hand read-out from the resolved spirit cards.
 *
 * Pure and renderer-free so the view model is pinnable without Phaser
 * (AC3/AC5): count plus summed strength, surfaced as the label the renderer
 * paints above the hand row.
 *
 * @param hand The hand's spirit cards, in hand order.
 */
export function handReadout(hand: readonly HandReadoutCard[]): HandReadout {
  const count = hand.length;
  const totalStrength = hand.reduce((sum, card) => sum + card.strength, 0);
  return { count, totalStrength, label: `Hand ${count} · Strength ${totalStrength}` };
}
