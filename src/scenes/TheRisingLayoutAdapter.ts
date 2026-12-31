/**
 * TheRisingLayoutAdapter -- maps the The Rising SLL layout document to
 * game-specific anchor points and band bounds.
 *
 * The SLL document (`src/layouts/rising.layout.json`) is the single source of
 * truth for every UI position in the game: the HUD (both victory-point totals),
 * the adversary draw deck and hand, the shared 5-slot
 * board, the player draw deck, the player hand and — the discard slice
 * (RISE-0MVLJDY46000S9I7 AC1) — each side's face-up discard pile to the
 * **right** of its own hand (player `discard`, `adversaryDiscard`), so the
 * rows read `deck → hand → discard` (RISE-0MX5UZAX4001TQ8K AC1/AC3). Nothing
 * in the scene/renderer layer hard-codes pixel positions.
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
 * viewport so the rows line up with one another. The board band itself is
 * centred (rect `x` 0.075 + `w` 0.85, anchors 0.1125/0.5/0.8875), so the
 * timeline row's envelope midpoint sits on the viewport midpoint (x = 640 at
 * 1280) with the same ≈198.4 px pitch and ≈48 px end margins it always had
 * (RISE-0MW0UUYAT008JYDD).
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
 * level with the adversary hand. The face-up discard piles sit at the far
 * right of their own rows in the far-right margin (anchor `x` 0.94 — the
 * mirror of the `x` 0.06 deck column), level with their hands: each row reads
 * deck → hand → discard, with ≈145 px of clear space between a full five-card
 * hand and the pile and a ≈11 px margin to the screen edge at 1280×720 — the
 * same margin the draw deck keeps from the left edge (RISE-0MX5UZAX4001TQ8K;
 * producer review 2026-12-28, RISE-0MXN027SG002QVJ9).
 * The timeline row is centred equidistant
 * between the two hand centre lines, and the four band captions are gone
 * (their `label` anchors were removed with them).
 *
 * The `endTurn` zone sits directly above the player's discard pile, in the gap
 * between the timeline (board) row's bottom edge and the discard pile's top
 * edge: its `center` anchor positions the **End turn** button
 * (producer review 2026-12-28, RISE-0MXN027SG002QVJ9) horizontally centred on
 * the pile's column (`x` 0.94) and vertically centred in that gap (`y` 0.7065).
 *
 * @module src/scenes/TheRisingLayoutAdapter
 */

import { layoutCardPositions } from '@ui/layoutCardPositions';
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
  endTurn: {
    center: { x: 0.94, y: 0.7065 },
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
    left: { x: 0.1125, y: 0.533 },
    center: { x: 0.5, y: 0.533 },
    right: { x: 0.8875, y: 0.533 },
  },
  drawDeck: {
    left: { x: 0.02, y: 0.88 },
    center: { x: 0.06, y: 0.88 },
    right: { x: 0.1, y: 0.88 },
  },
  discard: {
    center: { x: 0.94, y: 0.88 },
  },
  hand: {
    left: { x: 0.2265625, y: 0.88 },
    center: { x: 0.5, y: 0.88 },
    right: { x: 0.7734375, y: 0.88 },
  },
  adversaryDiscard: {
    center: { x: 0.94, y: 0.1861 },
  },
  arena: {
    backdrop: { x: 0.5, y: 0.5 },
  },
  arenaAdversaryRow: {
    left: { x: 0.1125, y: 0.3 },
    center: { x: 0.5, y: 0.3 },
    right: { x: 0.8875, y: 0.3 },
  },
  arenaPlayerRow: {
    left: { x: 0.1125, y: 0.7 },
    center: { x: 0.5, y: 0.7 },
    right: { x: 0.8875, y: 0.7 },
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

/**
 * Resolve an anchor in the player discard pile zone (default: `center`).
 *
 * The pile sits at the far right of the player row, right of the hand
 * (RISE-0MX5UZAX4001TQ8K AC1).
 */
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

/**
 * Resolve an anchor in the adversary discard pile zone (default: `center`).
 *
 * The pile sits at the far right of the adversary row, right of the hand
 * (RISE-0MX5UZAX4001TQ8K AC3).
 */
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

/** Resolve an anchor in the shared hand zone (default: `center`). */
export function resolveHandAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('hand', anchor, viewport);
}

/**
 * Resolve an anchor in the End turn zone (default: `center`).
 *
 * The zone sits directly above the player's discard pile, in the gap between
 * the timeline row and the hand row; its `center` anchor positions the End turn
 * button (producer review 2026-12-28, RISE-0MXN027SG002QVJ9).
 */
export function resolveEndTurnAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('endTurn', anchor, viewport);
}

/** Resolve an anchor in the arena backdrop zone (default: `backdrop`). */
export function resolveArenaBackdropAnchor(
  anchor: string = 'backdrop',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('arena', anchor, viewport);
}

/** Resolve an anchor in the arena adversary row zone (default: `center`). */
export function resolveArenaAdversaryRowAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('arenaAdversaryRow', anchor, viewport);
}

/** Resolve an anchor in the arena player row zone (default: `center`). */
export function resolveArenaPlayerRowAnchor(
  anchor: string = 'center',
  viewport: RisingViewport = THE_RISING_VIEWPORT,
): PixelPoint {
  return resolveAnchor('arenaPlayerRow', anchor, viewport);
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
  /**
   * The band directly above the player's discard pile.
   *
   * Its `center` anchor positions the **End turn** button (producer review
   * 2026-12-28, RISE-0MXN027SG002QVJ9): horizontally centred on the discard
   * pile's column, vertically centred in the gap below the timeline cards and
   * above the discard pile.
   */
  readonly endTurn: {
    readonly center: PixelPoint;
    readonly bounds: PixelRect;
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
  /**
   * The full-screen arena (parent AC1/AC2): the backdrop placement and the two
   * opposing contesting-card rows.
   *
   * `adversaryRow` stands **above** `playerRow` (matching the two-tone border:
   * adversary orange on top, player green below). Both rows mirror the board
   * band's horizontal envelope, so an arena row and a board row seat the same
   * card pitch.
   */
  readonly arena: {
    readonly backdrop: {
      readonly center: PixelPoint;
      readonly bounds: PixelRect;
    };
    readonly adversaryRow: RisingBandLayout;
    readonly playerRow: RisingBandLayout;
  };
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
 * The on-screen row targets of one arena row's contesting cards
 * (RISE-0MWGQKRP9001R7PW, parent AC1/AC2).
 *
 * The arena rows mirror the board band's horizontal envelope, so the two
 * arena rows seat their contesting cards on the same evenly spaced pitch the
 * board uses — left → right, one centre per card, on the row's centre line.
 * This is the arena-specific wrapper over {@link boardRowGeometry} the stage
 * reveal consumes, so the reveal and the shipped layout cannot drift.
 *
 * @param band      A resolved arena row band (`arena.adversaryRow` or
 *                  `arena.playerRow`).
 * @param cardCount Number of contesting cards in that row (clamped to ≥ 1).
 */
export function arenaRowCentres(
  band: RisingBandLayout,
  cardCount: number,
): PixelPoint[] {
  return boardRowGeometry(band, cardCount).centres.slice();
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
    endTurn: {
      center: resolveAnchor('endTurn', 'center', viewport, layout),
      bounds: resolveZoneBounds('endTurn', viewport, layout),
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
    arena: {
      backdrop: {
        center: resolveAnchor('arena', 'backdrop', viewport, layout),
        bounds: resolveZoneBounds('arena', viewport, layout),
      },
      adversaryRow: buildBand('arenaAdversaryRow', viewport, layout),
      playerRow: buildBand('arenaPlayerRow', viewport, layout),
    },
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
// that, deeper stacks **compress to the minimum offset** (the top card's
// tooltip summary states the true depth), so a stack of any depth never spills
// into a neighbour.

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
 * stops spreading: deeper members collapse onto the outermost offset, where
 * each still paints its own strength badge in the uncovered top-left corner
 * and the card tooltip's stack summary states the depth — no card face paints
 * an `×N` count (`RISE-0MW122SOF006HFB7`).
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
 * **Paint-order contract (RISE-0MWBXMJXW0089NDF):** index ascending is the
 * renderer's paint order, so a fan's at-rest z-order follows its geometry —
 * left → right = back → front. The offsets ascend (non-strictly: a compressed
 * deep stack repeats the outermost offset) exactly left → right, and the
 * renderer adds the members by index at the shared depth `0`, so a card to the
 * right is painted after — and therefore renders at or above — the card to its
 * left, with the top member (index `depth - 1`, the rightmost) painted last.
 * The one exception is the presentation-only hover raise
 * ({@link stackMemberRaise}), which steps a covered member to the front while
 * the pointer holds it and restores the exact resting fan transform on leave.
 *
 * The step between adjacent members shrinks as the stack deepens (`maxSpread /
 * (depth - 1)`), never exceeding the preferred offset and never dropping below
 * the minimum offset. Once the fan is fully compressed the remaining members
 * collapse onto the outermost offset — the geometry stops growing, every
 * collapsed member keeps its own strength badge visible, and the card
 * tooltip's stack summary carries the depth (no card face paints an `×N`
 * count, `RISE-0MW122SOF006HFB7`), so an unlimited stack never overruns the
 * cell.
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
// The original fan spent half the slot cell's slack and never tilted, so a
// covered member's strength badge (now in the top-left corner) was hidden
// behind its neighbour. The row is spread (RISE-0MVWVW3J8003QBCX F1) and the
// fan is re-sized to the **inter-card gap** the wider row opens up, with the
// step floored at the badge's horizontal extent so a covered member's badge
// stays readable, and a per-member tilt so the pile reads as a fanned stack.
//
// The producer's audit of RISE-0MVTTFYF900241LO (2026-11-03) then asked for
// "another 15 degrees" of rotation and "double" the spacing — so the tilt cap
// is the shipped 4° plus 15° (19°) and the step **target** is twice the badge
// floor. The row's inter-card gap and the board band's reserved end margin
// bound how much of that target a fan can actually spend (see
// {@link boardSlotFanBudget}); a two-deep stack spends the whole budget and
// deeper stacks compress onto the remaining budget.

/**
 * The gap kept between a fanned stack's outermost edge (including a tilted
 * card's corner overhang) and the neighbouring slot's card/fan, in logical
 * pixels. The fan budget is the inter-card gap minus this separation.
 *
 * At the widened tilt cap the rotated corner spends most of this separation, so
 * a fully spread fan may **graze** a neighbouring card's edge — but never by
 * more than this value, and never anywhere near the neighbour's readable
 * top-left strength badge.
 */
export const RISING_STACK_FAN_SEPARATION_PX = 6;

/**
 * The maximum tilt of a fanned board card, in degrees.
 *
 * The shipped cap was 4° (RISE-0MVWVW3J8003QBCX AC3); the producer's audit of
 * RISE-0MVTTFYF900241LO asked for "another 15 degrees", so the cap is 19°.
 */
export const RISING_STACK_TILT_MAX_DEGREES = 19;

/**
 * Multiplier applied to {@link RISING_STACK_BADGE_STEP_PX} to form a fan's
 * **preferred** step.
 *
 * The producer's audit of RISE-0MVTTFYF900241LO asked the stacked cards to
 * "double their spacing", so the preferred step is twice the badge floor. The
 * resolved fan budget clamps it for the shipped row — the step is a target, not
 * a promise (see {@link boardSlotFanBudget}).
 */
export const RISING_STACK_FAN_STEP_SCALE = 2;

/**
 * The clear space kept between a fully spread, fully tilted end-slot fan and
 * the board band's edge, in logical pixels.
 *
 * An end slot (0 or the last) has the band edge rather than a neighbouring slot
 * on its open side, so this margin — not the inter-card gap — bounds its fan at
 * the widened tilt cap. It is the ≥ 10 px guarantee RISE-0MVWVW3J8003QBCX AC1
 * asks for.
 */
export const RISING_STACK_FAN_BAND_MARGIN_PX = 10;

/** Radians per degree, for converting the tilt limit. */
const DEGREES_TO_RADIANS = Math.PI / 180;

/**
 * The horizontal half-extent of a card rotated by `angle` radians.
 *
 * A rotated rectangle's axis-aligned footprint grows with the tilt, which is
 * what a fan's outer members have to spend of the inter-slot room. Pure, so the
 * fan budget and the tests derive the same overhang the renderer paints.
 *
 * @param angle     Rotation in radians (the sign does not matter).
 * @param cardWidth  Rendered card width (defaults to the shipped 132 px).
 * @param cardHeight Rendered card height (defaults to the shipped 163 px).
 */
export function tiltedCardHalfWidth(
  angle: number,
  cardWidth: number = CARD_FACE_WIDTH,
  cardHeight: number = CARD_FACE_HEIGHT,
): number {
  return (
    (cardWidth / 2) * Math.abs(Math.cos(angle)) +
    (cardHeight / 2) * Math.abs(Math.sin(angle))
  );
}

/** The fan budget at the tilt cap: the widest a fully tilted fan member reaches. */
const TILTED_FAN_HALF_WIDTH_PX = tiltedCardHalfWidth(
  RISING_STACK_TILT_MAX_DEGREES * DEGREES_TO_RADIANS,
);

/**
 * The horizontal budget the pre-face-off support staging fan may spend on each
 * side of the contested slot centre (RISE-0MXUB0TD90093OOV, parent
 * RISE-0MXU9ZQ8Q004QFNP).
 *
 * The staged supporters fan out around the contested slot through
 * {@link stackFanSpreads} so every contributing card reads as its own card
 * (a sliver and its top-left strength badge) rather than stacking behind its
 * neighbours. A board stack's fan is bounded by its own slot cell; the staged
 * cards are only shown over the slots their own supporters vacated, so their
 * bound is the **viewport edge**: the outermost tilted corner stays a margin
 * inside it. The budget only compresses deeper fans — a shallow one reaches
 * the stack fan's own preferred step (twice the badge step).
 *
 * @param slotCentreX The x of the contested slot's centre.
 * @param viewportWidth The resolved viewport width (defaults to the shipped 1280).
 * @param maxAngleDegrees The fan's tilt cap (defaults to the stack fan's 19°).
 * @param margin Gap kept between the fan's outermost tilted corner and the edge.
 */
export function supportPreviewFanBudget(
  slotCentreX: number,
  viewportWidth: number = THE_RISING_VIEWPORT.width,
  maxAngleDegrees: number = RISING_STACK_TILT_MAX_DEGREES,
  margin: number = RISING_STACK_FAN_BAND_MARGIN_PX,
): number {
  const halfExtent = maxAngleDegrees === RISING_STACK_TILT_MAX_DEGREES
    ? TILTED_FAN_HALF_WIDTH_PX
    : tiltedCardHalfWidth(Math.max(0, maxAngleDegrees) * DEGREES_TO_RADIANS);
  const sideRoom = Math.min(slotCentreX, Math.max(0, viewportWidth - slotCentreX));
  return Math.max(0, sideRoom - halfExtent - margin);
}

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
 * The horizontal budget a board stack's fan may spend on **each** side of the
 * slot centre — the maximum absolute offset of its outermost member.
 *
 * Three bounds apply, and the smallest wins:
 *
 * - the **inter-card gap** less the inter-slot separation (≈60.4 px at the
 *   shipped pitch of ≈198.4 px), the room between a slot's fan and its
 *   neighbour's card; and
 * - the **board band's end margin**: the tilted outer corner of a fully spread
 *   fan must stop {@link RISING_STACK_FAN_BAND_MARGIN_PX} short of the band edge
 *   on a slot with no neighbour (≈48 px at the shipped row); and
 * - the **slot cell**: a fanned card face must never leave its own cell
 *   ({@link boardSlotFanSpreadLimit}, ≈40.8 px at the shipped five-slot row),
 *   which is what keeps a centred fan inside its slot on both sides.
 *
 * The slot-cell bound decides the shipped budget once the fan is centred: a
 * card 132 px wide in a ≈217.6 px cell may move at most ≈42.8 px before its
 * face leaves the cell, less the readability margin. Consumers treat the value
 * as a **maximum** offset — {@link stackFanSpreads} still aims at the doubled
 * step target and only compresses to this budget when it must.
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
  const gapBudget = Math.max(
    0,
    boardSlotGap(band, slotCount, cardWidth) - RISING_STACK_FAN_SEPARATION_PX,
  );
  const cellBudget = boardSlotFanSpreadLimit(
    boardSlotCellWidth(band, slotCount),
    cardWidth,
  );
  const { centres } = boardRowGeometry(band, slotCount);
  const boundsLeft = band.bounds.x;
  if (centres.length === 0 || boundsLeft === undefined) {
    return Math.min(gapBudget, cellBudget);
  }
  // The end slot's fan opens towards the band edge, so its tilted outer corner
  // must stop the reserved margin short of `bounds.x`.
  const endMarginBudget = Math.max(
    0,
    centres[0].x - boundsLeft - RISING_STACK_FAN_BAND_MARGIN_PX - TILTED_FAN_HALF_WIDTH_PX,
  );
  return Math.min(gapBudget, endMarginBudget, cellBudget);
}

/**
 * Distance a raised board card steps along its own fan axis, in logical pixels.
 *
 * Hovering the visible (uncovered) region of a covered stack member brings it
 * to the front and steps it **out of the pile** — off the side its stack-mate
 * paints clear of — so its whole face reads clear of its stack-mates
 * (RISE-0MW11SN8O005WV49 AC1). The direction is the member's **uncovered**
 * side (see {@link stackMemberRaise}), never derived from the sign of its own
 * offset: after the fan was centred (RISE-0MW18QHGM008WCZG) the members right
 * of the centre are covered on their **right** and exposed on their **left**,
 * so a `sign(offset)` step pushed the face out from under the pointer and the
 * next move re-targeted it to a stack-mate.
 *
 * The value is tuned by eye at the shipped 1280×720 geometry and is deliberately
 * a **tunable constant**: no acceptance criterion pins the pixel value, and a
 * re-tune is a one-line change. The lift applies to a **covered** member only;
 * the top member and a one-card slot are unchanged.
 */
export const RISING_CARD_RAISE_LIFT_PX = 26;

/** One member of a tilted stack fan: its horizontal offset and its tilt. */
export interface StackFanSpread {
  /**
   * Horizontal offset from the slot centre. The fan is a **centred row**: for
   * an odd depth the middle member is exactly `0`, the pairs around it are
   * equal and opposite, and for an even depth every member sits off centre in
   * an equal-and-opposite pair (RISE-0MW18QHGM008WCZG).
   */
  readonly offset: number;
  /**
   * Tilt in radians, **proportional to the offset** (the core `HandView` rule):
   * `0` at the row centre, the tilt cap at the outermost member, and opposite
   * signs for the members either side of the centre.
   */
  readonly angle: number;
}

/** Overrides for {@link stackFanSpreads}; every value has a shipped default. */
export interface StackFanSpreadOptions {
  /**
   * The fan budget: the maximum absolute offset of the outermost member, one
   * side of the slot centre (see {@link boardSlotFanBudget}).
   */
  readonly budget?: number;
  /** The base of the step target: the badge's horizontal extent, doubled by
   * {@link RISING_STACK_FAN_STEP_SCALE}. */
  readonly badgeStep?: number;
  /** The maximum per-member tilt, in degrees. */
  readonly maxAngleDegrees?: number;
}

/**
 * The per-member offsets **and tilts** of a board stack's centred fan,
 * bottom → top.
 *
 * The members form the **centred row** of the core engine's hand layout: their
 * offsets come straight from {@link layoutCardPositions} (`centerX: 0`, the row
 * compressed to the fan budget with its `maxWidth` rule), so the fan is centred
 * on the slot rather than anchored to its top card. The row's step aims at
 * **twice** the badge's horizontal extent ({@link RISING_STACK_FAN_STEP_SCALE},
 * the producer's "double their spacing") and compresses as the depth grows,
 * exactly as a hand row compresses. A two-deep stack therefore splits the
 * doubled step symmetrically about the slot centre, and an odd depth keeps its
 * middle member on the centre.
 *
 * Each member then tilts by the core `HandView` rule: the angle is
 * **proportional to the member's offset from the row centre**, `0` at the
 * centre and the tilt cap at the outermost member, so the pairs either side of
 * the centre lean equal and opposite (RISE-0MW18QHGM008WCZG AC1–AC3).
 *
 * **Paint-order contract (RISE-0MWBXMJXW0089NDF):** the returned array is the
 * renderer's paint order — index ascending = left → right = back → front. The
 * offsets ascend exactly left → right (they are the centred row's positions,
 * so a rightward member has a larger offset than its left neighbour), the
 * renderer adds the members by index at the shared Phaser depth `0`, a card to
 * the right therefore renders at or above the card to its left, and the top
 * member (index `depth - 1`, the rightmost) is painted last. The one
 * exception is the presentation-only hover raise
 * ({@link stackMemberRaise}), which pops a covered member to the front while
 * the pointer holds it and restores the exact resting fan transform on leave.
 *
 * Index `0` is the bottom-most member (left → right, ascending offset) and
 * index `depth - 1` the **top**, painted last so it covers the members below.
 * The exposed top-left badge corner of every shallow-stack member stays clear
 * of the member above it (step ≥ the badge's extent) until the budget
 * compresses a deep stack; the fan never leaves its slot cell or overlaps a
 * neighbouring slot's cards at the shipped 1280×720 geometry.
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
  const stepTarget = badgeStep * RISING_STACK_FAN_STEP_SCALE;
  const maxAngle =
    Math.max(0, options.maxAngleDegrees ?? RISING_STACK_TILT_MAX_DEGREES) *
    DEGREES_TO_RADIANS;

  // The centred row comes from the core hand-layout helper. Its `maxWidth` is
  // the edge-to-edge span that keeps the outermost card face within `budget` of
  // the centre, so it compresses the step exactly when the depth outgrows the
  // slot — the same arithmetic a hand row uses (RISE-0MW18QHGM008WCZG AC3).
  const maxWidth = 2 * budget + CARD_FACE_WIDTH;
  const { positions } = layoutCardPositions({
    count,
    cardWidth: CARD_FACE_WIDTH,
    gap: stepTarget - CARD_FACE_WIDTH,
    centerX: 0,
    maxWidth,
  });

  // The row's half-span is the outermost member's offset — the `HandView`
  // `halfSpan` — so the tilt is proportional to the offset and reaches the cap
  // only at the ends of the fan (0° on the centre member of an odd depth).
  const offsets = positions.length > 0
    ? positions
    : Array.from({ length: count }, () => 0);
  const halfSpan = Math.max(...offsets.map((offset) => Math.abs(offset)));
  return offsets.map((offset) => {
    const angle = halfSpan === 0 ? 0 : (offset / halfSpan) * maxAngle;
    return { offset, angle: angle === 0 ? 0 : angle };
  });
}

// ── Hover raise geometry (RISE-0MW11SN8O005WV49) ─────────────
//
// Hovering a covered member of a board stack brings it to the front and steps
// it out of the pile, then restores it on leave. The geometry is here beside
// the fan it acts on: the renderer applies the transforms, the unit tests pin
// them without Phaser, and the direction rides on the member's own fan offset
// so the fan shape is never assumed.

/**
 * A board-stack member's rest and raised fan transforms, plus whether the
 * member is covered by the members painted after it.
 */
export interface StackMemberRaise {
  /** The member's resting fan transform (the value {@link stackFanSpreads} prescribes). */
  readonly rest: StackFanSpread;
  /**
   * The member's raised fan transform: {@link rest} displaced towards its
   * **uncovered** side (the side the stack-mate painted above it leaves
   * exposed) by the lift distance, keeping its tilt. Equals {@link rest} for a
   * member that is not covered or sits on the fan centre (no lift).
   */
  readonly raised: StackFanSpread;
  /** Whether a member painted after this one can cover it (the top is never covered). */
  readonly covered: boolean;
}

/**
 * Compute a board-stack member's rest and raised transforms.
 *
 * Index `0` is the bottom-most member and `depth - 1` the **top**, which is
 * painted last and therefore never covered — hovering it is a z-order no-op, so
 * its raised transform equals its rest transform. Every lower member is at
 * least partly covered by the members painted after it and steps towards its
 * **uncovered** side — the side its covering stack-mate leaves exposed —
 * keeping its tilt.
 *
 * The direction is read from the stack-mate painted directly above the member
 * (`spreads[index + 1]`), so it follows the fan's paint order rather than
 * assuming a shape: when the neighbour sits to the member's right, the member
 * is exposed on its left and steps left, and vice versa. This is what keeps the
 * raised face **under the pointer**: the trigger is in the exposed sliver, and
 * stepping towards that sliver can never move the face out from under it (AC2).
 * The shipped centred fan paints left → right, so every covered member's
 * neighbour is to its right and every step is leftwards — including the
 * members right of the fan centre.
 *
 * A member sitting exactly on the fan centre (an odd fan's middle member) has
 * its whole face exposed by the forward z-order raise alone; stepping it would
 * only collide with a stack-mate, so it keeps its offset (it still returns
 * `covered: true` so the renderer brings it forward).
 *
 * Pure and renderer-free (consumed by the renderer and unit-tested directly).
 *
 * @param spreads The fan, from {@link stackFanSpreads}, bottom → top.
 * @param index   The hovered member's index.
 * @param lift    The step distance, in logical pixels (defaults to
 *                {@link RISING_CARD_RAISE_LIFT_PX}).
 */
export function stackMemberRaise(
  spreads: readonly StackFanSpread[],
  index: number,
  lift: number = RISING_CARD_RAISE_LIFT_PX,
): StackMemberRaise {
  const rest = spreads[index] ?? { offset: 0, angle: 0 };
  const covered = index >= 0 && index < spreads.length - 1;

  // The neighbour painted directly above is what covers this member, so the
  // exposed sliver is on the opposite side of it. Reading the direction from
  // the pair keeps the helper fan-shape-agnostic; a coincident neighbour (a
  // fully compressed fan) is invisible, so fall back to the member's own axis.
  const above = spreads[index + 1];
  const uncoveredDirection =
    above && above.offset !== rest.offset
      ? Math.sign(rest.offset - above.offset)
      : Math.sign(rest.offset);

  // A member on the fan centre is exposed by the z-order raise alone and has no
  // sliver to step away from; stepping it would only collide with a stack-mate.
  const direction = rest.offset === 0 ? 0 : uncoveredDirection;
  const step = direction === 0 ? 0 : Math.max(0, lift);
  const raised = covered && step !== 0
    ? { offset: rest.offset + direction * step, angle: rest.angle }
    : rest;
  return { rest, raised, covered };
}
