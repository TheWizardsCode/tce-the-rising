/**
 * Unit tests for the The Rising SLL layout adapter (F4, AC1/AC2, confirmed loop).
 *
 * These are pure tests: the layout engine and schema modules are Phaser-free,
 * so the adapter can be exercised in Node. They assert observable behaviour of
 * the public API — resolution of the shipped layout, fail-fast parsing and
 * sensible viewport-relative fallbacks — rather than re-implementing the SLL
 * maths. The confirmed core loop removes the Memory/Insight HUD, the old
 * timeline/market bands and the conversation overlay (AC4): the layout carries
 * the HUD (clock/VP), the shared board, both draw decks and both hands.
 */
import { describe, expect, it } from 'vitest';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  boardSlotCentres,
  createTheRisingLayout,
  parseTheRisingLayout,
  resolveAdversaryHandAnchor,
  resolveBoardAnchor,
  resolveHudAnchor,
  resolveHandAnchor,
  resolveDrawDeckAnchor,
  resolveAdversaryDeckAnchor,
  resolveDiscardAnchor,
  resolveAdversaryDiscardAnchor,
  resolveAnchor,
  resolveZoneBounds,
  BOARD_SLOT_CARD_SLACK_MARGIN_PX,
  RISING_STACK_FAN_MAX_SPREAD_PX,
  RISING_STACK_FAN_MIN_OFFSET_PX,
  RISING_STACK_FAN_PREFERRED_OFFSET_PX,
  boardSlotCellWidth,
  boardSlotFanSpreadLimit,
  boardSlotHorizontalSlack,
  handFanGeometry,
  handReadout,
  stackFanOffsets,
  RISING_HAND_FAN_ARC_RADIUS_PX,
  RISING_HAND_FAN_MAX_TILT_DEGREES,
  RISING_HAND_FAN_MIN_STEP_PX,
  RISING_HAND_FAN_PREFERRED_STEP_PX,
} from '../../src/scenes/TheRisingLayoutAdapter';
import {
  CARD_BOARD_STACK_OFFSET_RATIO,
  CARD_FACE_HEIGHT,
  CARD_FACE_WIDTH,
} from '../../src/scenes/TheRisingCardFace';
import { ROSTER } from '../../src/TheRisingContent';
import { HAND_CAP } from '../../src/TheRisingState';

const VIEWPORT = { width: 1280, height: 720 };

/** The rendered card width (`CARD_FACE_WIDTH` / `RISING_CARD_W`). */
const CARD_WIDTH = CARD_FACE_WIDTH;
/** The rendered card height (`CARD_FACE_HEIGHT` / `RISING_CARD_H`). */
const CARD_HEIGHT = CARD_FACE_HEIGHT;
/** Horizontal gap between cards (`RISING_CARD_GAP` in the renderer). */
const CARD_GAP = 10;
/** Half the vertical span of a board slot's two stacked cards. */
const BOARD_STACK_HALF = CARD_HEIGHT / 2 + CARD_HEIGHT * CARD_BOARD_STACK_OFFSET_RATIO;
const SLOT_COUNT = 5;

/** The right edge of an optional-field rectangle. */
function rectRight(rect: { x?: number; width?: number }): number {
  return (rect.x ?? 0) + (rect.width ?? 0);
}

/** The bottom edge of an optional-field rectangle. */
function rectBottom(rect: { y?: number; height?: number }): number {
  return (rect.y ?? 0) + (rect.height ?? 0);
}

describe('TheRisingLayoutAdapter', () => {
  it('parses the shipped layout document', () => {
    expect(THE_RISING_LAYOUT.id).toBe('the-rising');
    const zoneNames = Object.keys(THE_RISING_LAYOUT.zones);
    expect(zoneNames).toContain('hud');
    expect(zoneNames).toContain('board');
    expect(zoneNames).toContain('drawDeck');
    expect(zoneNames).toContain('adversaryHand');
    expect(zoneNames).toContain('adversaryDeck');
    expect(zoneNames).toContain('hand');
    // The discard slice (RISE-0MVLJDY46000S9I7 AC1): both per-side discard
    // piles ship as first-class zones.
    expect(zoneNames).toContain('discard');
    expect(zoneNames).toContain('adversaryDiscard');
    // Retired zones never ship (AC4): no conversation overlay, no
    // timeline/adversary-row bands, no separate memory/insight anchors.
    expect(zoneNames).not.toContain('conversationOverlay');
    expect(zoneNames).not.toContain('timeline');
    expect(zoneNames).not.toContain('adversaryRow');
    expect(zoneNames).not.toContain('cloudedPile');
  });

  it('throws at parse time for an invalid layout document', () => {
    expect(() => parseTheRisingLayout({ version: 1, id: 'broken' })).toThrow(
      /Invalid The Rising SLL layout/,
    );
  });

  it('resolves the HUD anchors in viewport pixels with the clock at the centre', () => {
    const playerVp = resolveHudAnchor('playerVp', VIEWPORT);
    const clock = resolveHudAnchor('clock', VIEWPORT);
    const adversaryVp = resolveHudAnchor('adversaryVp', VIEWPORT);

    // The clock sits at the horizontal centre; Player VP left, Adversary VP right.
    expect(clock.x).toBeCloseTo(0.5 * 1280, 5);
    expect(playerVp.x).toBeLessThan(clock.x);
    expect(adversaryVp.x).toBeGreaterThan(clock.x);
  });

  it('resolves the HUD scoreboard left → right: Player VP, clock, Adversary VP', () => {
    const playerVp = resolveHudAnchor('playerVp', VIEWPORT);
    const clock = resolveHudAnchor('clock', VIEWPORT);
    const adversaryVp = resolveHudAnchor('adversaryVp', VIEWPORT);
    expect(playerVp.x).toBeLessThan(clock.x);
    expect(clock.x).toBeLessThan(adversaryVp.x);
    for (const anchor of [playerVp, adversaryVp, clock]) {
      expect(anchor.y).toBeGreaterThan(0);
      expect(anchor.y).toBeLessThan(VIEWPORT.height);
    }
  });

  it('resolves the band anchors with left < center < right', () => {
    for (const resolve of [
      resolveDrawDeckAnchor,
      resolveAdversaryHandAnchor,
      resolveHandAnchor,
      resolveBoardAnchor,
    ]) {
      const left = resolve('left', VIEWPORT);
      const center = resolve('center', VIEWPORT);
      const right = resolve('right', VIEWPORT);
      expect(left.x).toBeLessThan(center.x);
      expect(center.x).toBeLessThan(right.x);
      expect(center.y).toBeGreaterThan(0);
      expect(center.y).toBeLessThan(VIEWPORT.height);
    }
  });

  it('resolves both draw-deck piles into one left-hand column, player below adversary', () => {
    const player = resolveDrawDeckAnchor('center', VIEWPORT);
    const adversary = resolveAdversaryDeckAnchor('center', VIEWPORT);
    expect(player.x).toBeGreaterThan(0);
    // The two piles share the deck column ...
    expect(Math.abs(adversary.x - player.x)).toBeLessThanOrEqual(2);
    // ... with the adversary pile at the top and the player pile at the bottom.
    expect(player.y).toBeGreaterThan(adversary.y);
  });

  it('places the player draw deck in the bottom-left corner, level with the lowered player hand', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);

    // The deck has left the timeline row and sits in the bottom-left corner.
    expect(layout.drawDeck.center.x).toBeLessThan(0.15 * VIEWPORT.width);
    expect(layout.drawDeck.center.x).toBeGreaterThan(0);
    expect(layout.drawDeck.center.y).toBeGreaterThan(0.75 * VIEWPORT.height);
    expect(layout.drawDeck.center.y).toBeLessThan(VIEWPORT.height);

    // The player hand sits at the deck's height; its horizontal centre is
    // unchanged.
    expect(Math.abs(layout.hand.center.y - layout.drawDeck.center.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(layout.hand.center.x - VIEWPORT.width / 2)).toBeLessThanOrEqual(2);
  });

  it('adds a second adversary deck in the player deck column, level with the adversary hand', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);

    // Same column as the player deck (a shared left-hand deck column).
    expect(Math.abs(layout.adversaryDeck.center.x - layout.drawDeck.center.x)).toBeLessThanOrEqual(2);
    // Vertically level with the adversary hand's centre line.
    expect(Math.abs(layout.adversaryDeck.center.y - layout.adversaryHand.center.y)).toBeLessThanOrEqual(2);
    // ... which stays at the top of the board, clear of the HUD band.
    expect(layout.adversaryDeck.center.y).toBeLessThan(layout.board.center.y);
  });

  it('centres the timeline row equidistant between the two hand centre lines', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
    const midpoint = (layout.adversaryHand.center.y + layout.hand.center.y) / 2;

    expect(Math.abs(layout.board.center.y - midpoint)).toBeLessThanOrEqual(1);
    // The shared board really is between the hands.
    expect(layout.board.center.y).toBeGreaterThan(layout.adversaryHand.center.y);
    expect(layout.board.center.y).toBeLessThan(layout.hand.center.y);
  });

  it('keeps the deck column clear of the timeline row', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
    const slots = boardSlotCentres(layout.board, SLOT_COUNT);
    expect(slots).toHaveLength(SLOT_COUNT);

    const slot0LeftEdge = slots[0].x - CARD_WIDTH / 2;
    expect(layout.drawDeck.center.x + CARD_WIDTH / 2 + 8).toBeLessThan(slot0LeftEdge);
    // The board row stays inside its own band, right of the deck column.
    expect(slot0LeftEdge).toBeGreaterThanOrEqual(layout.board.bounds.x ?? 0);
  });

  it('removes the four band-caption anchor entries from the layout document', () => {
    // AC4: the "Draw Deck", "Adversary Hand", "Shared Board" and "Your Hand"
    // captions are gone, so their layout anchors go with them.
    for (const zone of ['adversaryHand', 'board', 'drawDeck', 'hand']) {
      expect(THE_RISING_LAYOUT.zones[zone]?.anchors?.label).toBeUndefined();
    }
  });

  it('seats five enlarged slots with an even gap inside the board band', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
    const slots = boardSlotCentres(layout.board, SLOT_COUNT);

    for (let slot = 1; slot < slots.length; slot += 1) {
      expect(slots[slot].x).toBeGreaterThan(slots[slot - 1].x);
      const edgeGap = slots[slot].x - slots[slot - 1].x - CARD_WIDTH;
      expect(edgeGap).toBeGreaterThanOrEqual(CARD_GAP - 2);
      expect(edgeGap).toBeLessThanOrEqual(CARD_GAP + 4);
      // No overlap between adjacent slot rectangles.
      expect(slots[slot].x - CARD_WIDTH / 2).toBeGreaterThan(slots[slot - 1].x + CARD_WIDTH / 2);
    }

    const rowLeft = slots[0].x - CARD_WIDTH / 2;
    const rowRight = slots[slots.length - 1].x + CARD_WIDTH / 2;
    expect(rowLeft).toBeGreaterThanOrEqual(layout.board.bounds.x ?? 0);
    expect(rowRight).toBeLessThanOrEqual(rectRight(layout.board.bounds));

    // The row really uses the wide board band: five enlarged slots span more
    // than the retired 540 px envelope (AC4).
    expect(rowRight - rowLeft).toBeGreaterThanOrEqual(600);
    // ... and starts clear of the player's draw-deck pile.
    expect(rowLeft).toBeGreaterThanOrEqual(layout.drawDeck.center.x + CARD_WIDTH / 2 + 8);
  });

  it('gives both hand rows the full band width and centres them on the viewport', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);

    for (const band of [layout.hand, layout.adversaryHand]) {
      expect(band.bounds.x).toBe(0);
      expect(band.bounds.width).toBeCloseTo(VIEWPORT.width, 5);
      expect(Math.abs(band.center.x - VIEWPORT.width / 2)).toBeLessThanOrEqual(2);
      // A full five-card fan never compresses against the wider band: the
      // packed fan is far narrower than the row envelope the band offers.
      const fan = handFanGeometry(band);
      expect(band.maxWidth).toBeGreaterThanOrEqual(fan.spanWidth);
      expect(fan.fits).toBe(true);
    }
  });

  it('collapses an empty slot count to a single centre-half position', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
    const [only] = boardSlotCentres(layout.board, 0);
    expect(only.x).toBeCloseTo((layout.board.left.x + layout.board.right.x) / 2, 5);
    expect(only.y).toBe(layout.board.center.y);
  });

  it('keeps the same relative arrangement on a custom viewport', () => {
    const wide = { width: 1920, height: 1080 };
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, wide);
    const slots = boardSlotCentres(layout.board, SLOT_COUNT);

    // The deck/hand/adversary-deck arrangement is viewport-relative, not
    // fixed pixels: the deck stays in the bottom-left corner and the two
    // hands keep their relative vertical order at any size.
    expect(layout.drawDeck.center.x).toBeLessThan(0.15 * wide.width);
    expect(layout.drawDeck.center.y).toBeGreaterThan(0.75 * wide.height);
    expect(Math.abs(layout.hand.center.y - layout.drawDeck.center.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(layout.adversaryDeck.center.x - layout.drawDeck.center.x)).toBeLessThanOrEqual(2);
    expect(slots[0].x - CARD_WIDTH / 2).toBeGreaterThanOrEqual(layout.board.bounds.x);
    expect(slots[slots.length - 1].x + CARD_WIDTH / 2).toBeLessThanOrEqual(
      rectRight(layout.board.bounds),
    );
    for (const band of [layout.hand, layout.adversaryHand]) {
      expect(Math.abs(band.center.x - wide.width / 2)).toBeLessThanOrEqual(2);
    }
  });

  it('falls back to a viewport-relative point for an unknown zone', () => {
    const anchor = resolveAnchor('does-not-exist', 'center', VIEWPORT);
    expect(anchor.x).toBe(VIEWPORT.width / 2);
    expect(anchor.y).toBe(VIEWPORT.height / 2);
  });

  it('falls back to a full-width band for an unknown zone', () => {
    const bounds = resolveZoneBounds('does-not-exist', VIEWPORT);
    expect(bounds.x).toBe(0);
    expect(bounds.width).toBe(VIEWPORT.width);
    expect(bounds.height).toBeGreaterThan(0);
  });

  it('builds a composite layout whose bands are ordered and bounded', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);

    expect(layout.viewport).toEqual({ width: 1280, height: 720 });

    for (const band of [
      layout.drawDeck,
      layout.board,
      layout.adversaryHand,
      layout.hand,
    ]) {
      expect(band.left.x).toBeLessThan(band.center.x);
      expect(band.center.x).toBeLessThan(band.right.x);
      expect(band.maxWidth).toBeGreaterThan(0);
      expect(band.maxWidth).toBeLessThanOrEqual(VIEWPORT.width);
    }

    // Vertical order: HUD, then the adversary hand, then the shared board, then
    // the player hand (with the player deck in the bottom-left corner).
    expect(layout.adversaryHand.center.y).toBeLessThan(layout.board.center.y);
    expect(layout.board.center.y).toBeLessThan(layout.hand.center.y);
    expect(layout.hand.center.y).toBeLessThan(VIEWPORT.height);
  });

  it('honours a custom viewport when resolving the composite layout', () => {
    const wide = { width: 1920, height: 1080 };
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, wide);
    expect(layout.viewport).toEqual(wide);
    // The board band tracks the viewport width.
    expect(layout.board.left.x).toBeLessThan(layout.board.right.x);
    // The shipped canonical viewport is exported unchanged for callers.
    expect(THE_RISING_VIEWPORT).toEqual({ width: 1280, height: 720 });
  });
});

describe('TheRisingLayoutAdapter — enlarged-card row fit (AC2)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
  const hudBottom = rectBottom(resolveZoneBounds('hud', VIEWPORT));

  /** The vertical extent of each card row, from the resolved anchors. */
  function cardRows(): ReadonlyArray<{ name: string; top: number; bottom: number }> {
    return [
      {
        name: 'adversary hand',
        top: layout.adversaryHand.center.y - CARD_HEIGHT / 2,
        bottom: layout.adversaryHand.center.y + CARD_HEIGHT / 2,
      },
      {
        name: 'shared board',
        top: layout.board.center.y - BOARD_STACK_HALF,
        bottom: layout.board.center.y + BOARD_STACK_HALF,
      },
      {
        name: 'player hand',
        top: layout.hand.center.y - CARD_HEIGHT / 2,
        bottom: layout.hand.center.y + CARD_HEIGHT / 2,
      },
    ];
  }

  it('fits the rows below a re-derived 7% HUD band whose text does not move', () => {
    // The HUD band shrank so the enlarged rows fit; the HUD anchors (and so
    // every HUD text item) stay on their original 5% centre line.
    expect(hudBottom).toBeCloseTo(0.07 * VIEWPORT.height, 6);
    expect(layout.hud.playerVp.y).toBeCloseTo(0.05 * VIEWPORT.height, 6);
    expect(layout.hud.adversaryVp.y).toBeCloseTo(0.05 * VIEWPORT.height, 6);
  });

  it('seats all three card rows between the HUD band and the viewport bottom', () => {
    for (const row of cardRows()) {
      expect(row.top, `${row.name} top clears the HUD`).toBeGreaterThanOrEqual(hudBottom);
      expect(row.bottom, `${row.name} bottom stays on screen`).toBeLessThanOrEqual(
        VIEWPORT.height,
      );
    }

    // The board row is exactly two card heights tall: both cards of a slot are
    // fully visible and exactly touching, so no vertical space is spent on a
    // gap inside the stack (the tightest stack that hides no content).
    const boardRow = cardRows()[1];
    expect(boardRow.bottom - boardRow.top).toBeCloseTo(2 * CARD_HEIGHT, 6);
  });

  it('leaves a clear vertical gap between adjacent card rows', () => {
    const rows = cardRows();
    for (let index = 1; index < rows.length; index += 1) {
      const gap = rows[index].top - rows[index - 1].bottom;
      expect(gap, `${rows[index - 1].name} → ${rows[index].name} gap`).toBeGreaterThanOrEqual(4);
      expect(gap, `${rows[index - 1].name} → ${rows[index].name} gap`).toBeLessThanOrEqual(16);
    }
  });

  it('keeps the draw-deck pile clear of the HUD and inside its band', () => {
    expect(layout.drawDeck.center.y - CARD_HEIGHT / 2).toBeGreaterThanOrEqual(hudBottom);
    expect(layout.drawDeck.center.y + CARD_HEIGHT / 2).toBeLessThanOrEqual(VIEWPORT.height);
    expect(layout.drawDeck.center.x - CARD_WIDTH / 2).toBeGreaterThanOrEqual(
      layout.drawDeck.bounds.x,
    );
    expect(layout.drawDeck.center.x + CARD_WIDTH / 2).toBeLessThanOrEqual(
      rectRight(layout.drawDeck.bounds),
    );
  });

  it('keeps the adversary-deck band large enough for an enlarged card clear of the HUD', () => {
    const { center, bounds } = layout.adversaryDeck;
    expect(center.y - CARD_HEIGHT / 2).toBeGreaterThanOrEqual(hudBottom);
    expect(center.y + CARD_HEIGHT / 2).toBeLessThanOrEqual(VIEWPORT.height);
    expect(center.x - CARD_WIDTH / 2).toBeGreaterThanOrEqual(bounds.x);
    expect(center.x + CARD_WIDTH / 2).toBeLessThanOrEqual(rectRight(bounds));
    expect(center.y - CARD_HEIGHT / 2).toBeGreaterThanOrEqual(bounds.y);
    expect(center.y + CARD_HEIGHT / 2).toBeLessThanOrEqual(rectBottom(bounds));
  });

  it('keeps a full five-card hand row inside the viewport', () => {
    for (const band of [layout.hand, layout.adversaryHand]) {
      const fan = handFanGeometry(band);
      expect(fan.leftEdgeX).toBeGreaterThanOrEqual(0);
      expect(fan.rightEdgeX).toBeLessThanOrEqual(VIEWPORT.width);
    }
  });
});

// ── Discard piles (RISE-0MVLJDY46000S9I7 AC1) ─────────────────
//
// The discard slice adds a face-up discard pile per side: `discard` beside the
// player draw deck and `adversaryDiscard` beside the adversary draw deck. Both
// must be required zones in the shipped document, resolve from the document's
// anchors (never hard-coded pixels) and degrade to a viewport-relative anchor
// when a zone is missing.

describe('TheRisingLayoutAdapter — discard piles (AC1)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);

  it('lists both discard zones as required zones in the shipped document', () => {
    expect(THE_RISING_LAYOUT.requiredZones).toContain('discard');
    expect(THE_RISING_LAYOUT.requiredZones).toContain('adversaryDiscard');
  });

  it('positions both discard piles from the layout document beside their draw decks', () => {
    const playerDiscard = resolveDiscardAnchor('center', VIEWPORT);
    const adversaryDiscard = resolveAdversaryDiscardAnchor('center', VIEWPORT);

    // Each pile sits to the right of its own draw deck, in the same row: the
    // player pair at the bottom edge, the adversary pair at the top. The
    // 0.17 column clears the widened hand row's first card (RISE-0MVHAIMRX009TANS
    // widened the 96:130 face into the 132×163 format).
    expect(playerDiscard).toEqual({ x: 0.17 * VIEWPORT.width, y: 0.88 * VIEWPORT.height });
    expect(adversaryDiscard).toEqual({
      x: 0.17 * VIEWPORT.width,
      y: 0.1861 * VIEWPORT.height,
    });

    // Each pile sits to the right of its own draw deck, in the same row: the
    // player pair at the bottom edge, the adversary pair at the top.
    expect(playerDiscard.x).toBeGreaterThan(layout.drawDeck.center.x);
    expect(playerDiscard.y).toBeCloseTo(layout.drawDeck.center.y, 5);
    expect(adversaryDiscard.x).toBeGreaterThan(layout.adversaryDeck.center.x);
    expect(adversaryDiscard.y).toBeCloseTo(layout.adversaryDeck.center.y, 5);
  });

  it('composes the discard piles into the resolved layout', () => {
    expect(layout.discard.center).toEqual(resolveDiscardAnchor('center', VIEWPORT));
    expect(layout.discard.bounds.width).toBeGreaterThan(0);
    expect(layout.adversaryDiscard.center).toEqual(
      resolveAdversaryDiscardAnchor('center', VIEWPORT),
    );
    expect(layout.adversaryDiscard.bounds.width).toBeGreaterThan(0);

    // The discard piles never collide with a draw deck (the two are drawn as
    // separate, readable piles, not stacked on top of each other).
    expect(layout.discard.center.x - CARD_WIDTH / 2).toBeGreaterThan(
      layout.drawDeck.center.x + CARD_WIDTH / 2,
    );
    expect(layout.adversaryDiscard.center.x - CARD_WIDTH / 2).toBeGreaterThan(
      layout.adversaryDeck.center.x + CARD_WIDTH / 2,
    );
  });

  it('scales both discard piles with the viewport (no hard-coded pixels)', () => {
    const wide = { width: 1920, height: 1080 };
    const wideLayout = createTheRisingLayout(THE_RISING_LAYOUT, wide);
    expect(wideLayout.discard.center).toEqual({
      x: 0.17 * wide.width,
      y: 0.88 * wide.height,
    });
    expect(wideLayout.adversaryDiscard.center).toEqual({
      x: 0.17 * wide.width,
      y: 0.1861 * wide.height,
    });
  });

  it('falls back to a viewport-relative anchor when a discard zone is missing', () => {
    // A document that predates the discard zones still resolves both piles:
    // the adapter's fallback anchors keep the piles beside their draw decks.
    const zones: Record<string, (typeof THE_RISING_LAYOUT.zones)[string]> = {
      ...THE_RISING_LAYOUT.zones,
    };
    delete zones.discard;
    delete zones.adversaryDiscard;
    const stripped = { ...THE_RISING_LAYOUT, zones, requiredZones: [] };

    const player = resolveAnchor('discard', 'center', VIEWPORT, stripped);
    const adversary = resolveAnchor('adversaryDiscard', 'center', VIEWPORT, stripped);
    expect(player).toEqual({
      x: 0.17 * VIEWPORT.width,
      y: 0.88 * VIEWPORT.height,
    });
    expect(adversary).toEqual({
      x: 0.17 * VIEWPORT.width,
      y: 0.1861 * VIEWPORT.height,
    });

    // The fallback bounds stay on screen and card-sized-or-larger.
    for (const zone of ['discard', 'adversaryDiscard']) {
      const bounds = resolveZoneBounds(zone, VIEWPORT, stripped);
      expect(bounds.x).toBe(0);
      expect(bounds.width).toBe(VIEWPORT.width);
      expect(bounds.height).toBeGreaterThan(0);
    }
  });
});

// ── Stacked-slot fan geometry (RISE-0MVSRUEZ0009O4QG) ────────
//
// A slot's side is a stack (RISE-0MVSRU8Y3001CZGD) and the renderer paints it
// as a fan: the top (most recently played) card sits at the slot centre and the
// members below it are offset horizontally. These assertions pin the geometry
// the renderer and the animator consume, so the fan cannot silently drift:

describe('TheRisingLayoutAdapter — stacked-slot fan geometry', () => {
  const layout = createTheRisingLayout();
  const CELL_WIDTH = boardSlotCellWidth(layout.board, SLOT_COUNT);
  const SPREAD_LIMIT = boardSlotFanSpreadLimit(CELL_WIDTH);
  /** A slot's left/right cell edges around its centre, as the board draws them. */
  const cellEdges = (slotCentreX: number) => ({
    left: slotCentreX - CELL_WIDTH / 2,
    right: slotCentreX + CELL_WIDTH / 2,
  });

  it('gives each slot a cell with ~85 px of slack around the 132 px card face', () => {
    // The parent AC's arithmetic: the board band's 1088 px is split across five
    // slots, leaving 85.6 px of slack around a 132 px card face.
    expect(CELL_WIDTH).toBeCloseTo(217.6, 5);
    expect(boardSlotHorizontalSlack(CELL_WIDTH)).toBeCloseTo(85.6, 5);
    expect(boardSlotHorizontalSlack(CELL_WIDTH)).toBeGreaterThan(80);
    expect(boardSlotHorizontalSlack(CELL_WIDTH)).toBeLessThan(90);
    // The fan spends half that slack either side, less the readability margin.
    expect(SPREAD_LIMIT).toBeCloseTo(85.6 / 2 - BOARD_SLOT_CARD_SLACK_MARGIN_PX, 5);
    expect(RISING_STACK_FAN_MAX_SPREAD_PX).toBeCloseTo(SPREAD_LIMIT, 5);
  });

  it('returns no offsets for an empty side and the slot centre for a single card', () => {
    expect(stackFanOffsets(0)).toEqual([]);
    expect(stackFanOffsets(1)).toEqual([0]);
  });

  it('fans the members below a centred top card by the preferred offset', () => {
    // A two-card stack is one step wide, so the preferred offset is affordable
    // and the top card stays exactly on the slot centre.
    expect(stackFanOffsets(2)).toEqual([-RISING_STACK_FAN_PREFERRED_OFFSET_PX, 0]);
    expect(stackFanOffsets(3)).toEqual([
      -2 * RISING_STACK_FAN_PREFERRED_OFFSET_PX,
      -RISING_STACK_FAN_PREFERRED_OFFSET_PX,
      0,
    ]);
    // Five cards still fit the preferred offset: 4 × 14 = 56 > spread limit, so
    // the step already compresses to spread / 4.
    const five = stackFanOffsets(5);
    expect(five).toHaveLength(5);
    expect(five[4]).toBe(0);
    expect(Math.abs(five[0]!)).toBeCloseTo(SPREAD_LIMIT, 5);
  });

  it('shrinks the per-card offset as depth grows, never below the minimum floor', () => {
    /** The offset between the top card and the member directly below it. */
    const topStepOf = (depth: number): number => {
      const offsets = stackFanOffsets(depth);
      return Math.abs((offsets[depth - 1] ?? 0) - (offsets[depth - 2] ?? 0));
    };
    expect(topStepOf(2)).toBeCloseTo(RISING_STACK_FAN_PREFERRED_OFFSET_PX, 5);
    expect(topStepOf(3)).toBeCloseTo(RISING_STACK_FAN_PREFERRED_OFFSET_PX, 5);
    const medium = topStepOf(5);
    const deep = topStepOf(12);
    expect(medium).toBeLessThan(RISING_STACK_FAN_PREFERRED_OFFSET_PX);
    expect(medium).toBeGreaterThan(deep);
    // The fan compresses to the floor and stops there: deeper stacks repeat it.
    expect(deep).toBeCloseTo(RISING_STACK_FAN_MIN_OFFSET_PX, 5);
    expect(topStepOf(30)).toBeCloseTo(RISING_STACK_FAN_MIN_OFFSET_PX, 5);
  });

  it('keeps a deep stack compressed at the floor and inside its slot cell at every depth', () => {
    const slotCentre = boardSlotCentres(layout.board, SLOT_COUNT)[2]!;
    const edges = cellEdges(slotCentre.x);
    for (let depth = 1; depth <= 40; depth += 1) {
      const offsets = stackFanOffsets(depth);
      expect(offsets).toHaveLength(depth);
      // Bottom → top, the top card is the most recently played one: offset 0.
      expect(offsets[depth - 1]).toBe(0);
      for (const offset of offsets) {
        expect(offset).toBeLessThanOrEqual(0);
        expect(offset).toBeGreaterThanOrEqual(-SPREAD_LIMIT);
        const left = slotCentre.x + offset - CARD_WIDTH / 2;
        const right = slotCentre.x + offset + CARD_WIDTH / 2;
        // The fan never spills out of its own slot cell, so a deep stack cannot
        // bleed into a neighbouring slot.
        expect(left).toBeGreaterThanOrEqual(edges.left);
        expect(right).toBeLessThanOrEqual(edges.right);
      }
    }
  });

  it('collapses members past the floor onto the outermost offset, leaving the count badge to state the depth', () => {
    const offsets = stackFanOffsets(30);
    const distinct = new Set(offsets.map((offset) => offset.toFixed(3)));
    // The fan's footprint stops growing with depth: a 40-card stack occupies no
    // more distinct positions than a 30-card one, and never more than the
    // spread / floor arithmetic allows, because the surplus members pile up on
    // the outermost offset and the `×N` badge states the true depth.
    expect(distinct.size).toBeLessThanOrEqual(
      Math.ceil(SPREAD_LIMIT / RISING_STACK_FAN_MIN_OFFSET_PX) + 2,
    );
    expect(distinct.size).toBeLessThan(offsets.length);
    expect(new Set(stackFanOffsets(40).map((offset) => offset.toFixed(3))).size).toBe(
      distinct.size,
    );
    // The compressed fan is still ordered: each member is at least as far left
    // as the member above it.
    for (let index = 1; index < offsets.length; index += 1) {
      expect(offsets[index]!).toBeGreaterThanOrEqual(offsets[index - 1]!);
    }
  });

  it('honours an explicit budget so a re-themed board recalculates the spread', () => {
    // A narrow board (one 132 px card per 160 px cell) leaves only 14 px of
    // slack a side, so the fan compresses instead of overrunning the cell.
    const narrowSpread = boardSlotFanSpreadLimit(160);
    expect(narrowSpread).toBeCloseTo(12, 5);
    const offsets = stackFanOffsets(4, { maxSpread: narrowSpread });
    expect(offsets[0]).toBeCloseTo(-narrowSpread, 5);
    for (const offset of offsets) {
      expect(offset).toBeGreaterThanOrEqual(-narrowSpread);
    }
  });
});


// ── Hand fan geometry and read-out (RISE-0MVTTFYF900241LO) ───
//
// The player and adversary hands render as tightly packed fans built on the
// shared core `HandView` (AC1). The geometry is a **capacity template** derived
// from the resolved hand band, so a card's resting slot is stable as cards
// arrive or leave, each covered card keeps a visible sliver, and the fan stays
// inside its band. The read-out view model (count + summed strength) is pinned
// here too, so the label the renderer paints cannot drift from the hand it is
// describing (AC3).

describe('TheRisingLayoutAdapter — hand fan geometry', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);

  /** The discard column's right edge — the hand row must stay clear of it. */
  const DISCARD_COLUMN_RIGHT = rectRight(layout.discard.bounds);

  it('packs the hand into an overlapping fan at the preferred step inside the band', () => {
    const fan = handFanGeometry(layout.hand);

    expect(fan.capacity).toBe(HAND_CAP);
    expect(fan.step).toBeCloseTo(RISING_HAND_FAN_PREFERRED_STEP_PX, 5);
    // The step is the sliver: every covered card keeps this much of itself.
    expect(fan.sliver).toBeCloseTo(fan.step, 5);
    expect(fan.sliver).toBeGreaterThanOrEqual(RISING_HAND_FAN_MIN_STEP_PX);
    // Tightly packed: the step is a fraction of the 132 px face, not a gap.
    expect(fan.step).toBeLessThan(CARD_WIDTH / 2);
    expect(fan.step / CARD_WIDTH).toBeCloseTo(0.27, 2);

    // Five cards span 132 + 4 × 36 = 276 px, centred on the band.
    expect(fan.spanWidth).toBeCloseTo(276, 5);
    expect(fan.centreX).toBeCloseTo(layout.hand.center.x, 5);
    expect(fan.leftEdgeX + fan.spanWidth / 2).toBeCloseTo(fan.centreX, 5);
    expect(fan.rightEdgeX - fan.leftEdgeX).toBeCloseTo(fan.spanWidth, 5);
    expect(fan.slots).toHaveLength(HAND_CAP);

    // It fits the resolved band and never reaches the draw-deck/discard column.
    expect(fan.fits).toBe(true);
    expect(fan.leftEdgeX).toBeGreaterThan(DISCARD_COLUMN_RIGHT);
    expect(fan.rightEdgeX).toBeLessThan(VIEWPORT.width);
    for (const slot of fan.slots) {
      expect(slot.x - CARD_WIDTH / 2).toBeGreaterThanOrEqual(layout.hand.bounds.x ?? 0);
      expect(slot.x + CARD_WIDTH / 2).toBeLessThanOrEqual(rectRight(layout.hand.bounds));
    }
  });

  it('keeps every card on the same resting slot for hand sizes 0 to the five-card cap', () => {
    const template = handFanGeometry(layout.hand);

    for (let handSize = 0; handSize <= HAND_CAP; handSize += 1) {
      // A hand of `handSize` occupies the first `handSize` template slots; the
      // template itself is a pure function of the band, so none of them move.
      const occupied = template.slots.slice(0, handSize);
      expect(occupied).toHaveLength(handSize);
      occupied.forEach((slot, index) => {
        expect(slot.x).toBeCloseTo(template.slots[index]!.x, 5);
        expect(slot.y).toBeCloseTo(template.slots[index]!.y, 5);
        expect(slot.rotationDegrees).toBeCloseTo(template.slots[index]!.rotationDegrees, 5);
      });
      // Recomputing the geometry for this hand size yields the same template:
      // adding or removing a card never re-centres the fan.
      expect(handFanGeometry(layout.hand)).toEqual(template);
    }
  });

  it('keeps a minimum sliver between neighbours so no card is completely covered', () => {
    const fan = handFanGeometry(layout.hand);

    for (let index = 1; index < fan.slots.length; index += 1) {
      const gap = fan.slots[index]!.x - fan.slots[index - 1]!.x;
      expect(gap).toBeCloseTo(fan.step, 5);
      // The left neighbours are covered by the card to their right, but the
      // uncovered sliver never shrinks below the minimum.
      expect(gap).toBeGreaterThanOrEqual(RISING_HAND_FAN_MIN_STEP_PX);
    }
  });

  it('models a shallow arc with a symmetric tilt across the row', () => {
    const fan = handFanGeometry(layout.hand);
    const middle = fan.slots[Math.floor(fan.slots.length / 2)]!;
    const first = fan.slots[0]!;
    const last = fan.slots[fan.slots.length - 1]!;

    // The arc lifts the centre above the row's base line, and the edges stay
    // on their template y — a shallow fan, not a deep curve.
    expect(middle.y).toBeLessThan(fan.baseY);
    expect(fan.baseY - middle.y).toBeLessThan(CARD_HEIGHT / 10);
    expect(first.y).toBeGreaterThan(middle.y);
    expect(last.y).toBeGreaterThan(middle.y);

    // The tilt is symmetric: the left edge leans one way, the right the other,
    // and the centre card is upright.
    expect(first.rotationDegrees).toBeCloseTo(-RISING_HAND_FAN_MAX_TILT_DEGREES, 5);
    expect(last.rotationDegrees).toBeCloseTo(RISING_HAND_FAN_MAX_TILT_DEGREES, 5);
    expect(middle.rotationDegrees).toBeCloseTo(0, 5);
    for (const slot of fan.slots) {
      expect(Math.abs(slot.rotationDegrees)).toBeLessThanOrEqual(
        RISING_HAND_FAN_MAX_TILT_DEGREES,
      );
    }
  });

  it('compresses to the minimum sliver on a narrow band and reports when it cannot fit', () => {
    // A band only 200 px wide cannot seat five 132 px cards at a 36 px step:
    // the fan compresses to the minimum sliver and still reports honestly.
    const narrow = handFanGeometry(layout.hand, { maxWidth: 200 });
    expect(narrow.step).toBeCloseTo(RISING_HAND_FAN_MIN_STEP_PX, 5);
    expect(narrow.fits).toBe(false);
    expect(narrow.spanWidth).toBeCloseTo(
      CARD_WIDTH + (HAND_CAP - 1) * RISING_HAND_FAN_MIN_STEP_PX,
      5,
    );

    // A band with room for the full preferred fan keeps the preferred step.
    const roomy = handFanGeometry(layout.hand, { maxWidth: 4000 });
    expect(roomy.step).toBeCloseTo(RISING_HAND_FAN_PREFERRED_STEP_PX, 5);
    expect(roomy.fits).toBe(true);
  });

  it('honours explicit geometry overrides so a re-themed band recalculates the fan', () => {
    const fan = handFanGeometry(layout.hand, {
      capacity: 3,
      cardWidth: 100,
      preferredStep: 30,
      maxTiltDegrees: 0,
      arcRadius: 0,
    });
    expect(fan.capacity).toBe(3);
    expect(fan.slots).toHaveLength(3);
    expect(fan.step).toBeCloseTo(30, 5);
    expect(fan.spanWidth).toBeCloseTo(100 + 2 * 30, 5);
    for (const slot of fan.slots) {
      expect(slot.rotationDegrees).toBe(0);
      expect(slot.y).toBeCloseTo(fan.baseY, 5);
    }
    expect(RISING_HAND_FAN_ARC_RADIUS_PX).toBeGreaterThan(0);
  });
});

describe('TheRisingLayoutAdapter — hand read-out view model', () => {
  it('reads an empty hand as zero cards and zero strength', () => {
    expect(handReadout([])).toEqual({
      count: 0,
      totalStrength: 0,
      label: 'Hand 0 · Strength 0',
    });
  });

  it('sums the hand’s card strengths alongside the card count', () => {
    const hand = [{ strength: 2 }, { strength: 1 }, { strength: 3 }];
    expect(handReadout(hand)).toEqual({
      count: 3,
      totalStrength: 6,
      label: 'Hand 3 · Strength 6',
    });
  });

  it('reads a full five-card hand from real roster strengths', () => {
    const hand = ROSTER.spirits.slice(0, HAND_CAP);
    const readout = handReadout(hand);
    const expectedTotal = hand.reduce((sum, spirit) => sum + spirit.strength, 0);
    expect(readout.count).toBe(HAND_CAP);
    expect(readout.totalStrength).toBe(expectedTotal);
    expect(readout.label).toBe(`Hand ${HAND_CAP} · Strength ${expectedTotal}`);
  });
});
