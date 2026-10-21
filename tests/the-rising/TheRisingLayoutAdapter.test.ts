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
  resolveAnchor,
  resolveZoneBounds,
} from '../../src/scenes/TheRisingLayoutAdapter';
import {
  CARD_BOARD_STACK_OFFSET_RATIO,
  CARD_FACE_HEIGHT,
  CARD_FACE_WIDTH,
} from '../../src/scenes/TheRisingCardFace';

const VIEWPORT = { width: 1280, height: 720 };

/** The rendered card width (`CARD_FACE_WIDTH` / `RISING_CARD_W`). */
const CARD_WIDTH = CARD_FACE_WIDTH;
/** The rendered card height (`CARD_FACE_HEIGHT` / `RISING_CARD_H`). */
const CARD_HEIGHT = CARD_FACE_HEIGHT;
/** Horizontal gap between cards (`RISING_CARD_GAP` in the renderer). */
const CARD_GAP = 10;
/** Hand-row card spacing (`RISING_CARD_W + RISING_CARD_GAP`). */
const HAND_STEP = CARD_WIDTH + CARD_GAP;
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

  it('resolves both draw-deck piles', () => {
    const player = resolveDrawDeckAnchor('center', VIEWPORT);
    const adversary = resolveAdversaryDeckAnchor('center', VIEWPORT);
    expect(player.x).toBeGreaterThan(0);
    expect(adversary.x).toBeGreaterThan(player.x);
  });

  it('places the player draw deck immediately left of, and level with, the shared board row', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
    const slots = boardSlotCentres(layout.board, SLOT_COUNT);
    expect(slots).toHaveLength(SLOT_COUNT);

    const slot0LeftEdge = slots[0].x - CARD_WIDTH / 2;
    // The deck pile centre and its label sit left of the leftmost slot edge.
    expect(layout.drawDeck.center.x).toBeLessThan(slot0LeftEdge);
    expect(layout.drawDeck.label.x).toBeLessThan(slot0LeftEdge);
    // The board row begins entirely to the right of the deck zone.
    expect(slot0LeftEdge).toBeGreaterThanOrEqual(
      layout.drawDeck.bounds.x + (layout.drawDeck.bounds.width ?? 0),
    );
    // The deck is vertically aligned with the board row centre line (±20 px).
    expect(Math.abs(layout.drawDeck.center.y - slots[0].y)).toBeLessThanOrEqual(20);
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
    const idealCapRow = (SLOT_COUNT - 1) * HAND_STEP + CARD_WIDTH;

    for (const band of [layout.hand, layout.adversaryHand]) {
      expect(band.bounds.x).toBe(0);
      expect(band.bounds.width).toBeCloseTo(VIEWPORT.width, 5);
      expect(Math.abs(band.center.x - VIEWPORT.width / 2)).toBeLessThanOrEqual(2);
      // A full five-card hand never compresses against the wider band.
      expect(band.maxWidth).toBeGreaterThanOrEqual(idealCapRow);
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

    expect(layout.drawDeck.center.x).toBeLessThan(slots[0].x - CARD_WIDTH / 2);
    expect(Math.abs(layout.drawDeck.center.y - slots[0].y)).toBeLessThanOrEqual(20);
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
    // the player hand (with the draw deck beside it at the bottom).
    expect(layout.adversaryHand.center.y).toBeLessThan(layout.board.center.y);
    expect(layout.board.center.y).toBeLessThan(layout.hand.center.y);
    expect(layout.hand.center.y).toBeLessThan(VIEWPORT.height);
  });

  it('honours a custom viewport when resolving the composite layout', () => {
    const wide = { width: 1920, height: 1080 };
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, wide);
    expect(layout.viewport).toEqual(wide);
    // The clock anchor tracks the viewport centre.
    expect(layout.hud.clock.x).toBeCloseTo(wide.width / 2, 5);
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

  it('seats all three card rows between the HUD band and the viewport bottom', () => {
    for (const row of cardRows()) {
      expect(row.top, `${row.name} top clears the HUD`).toBeGreaterThanOrEqual(hudBottom);
      expect(row.bottom, `${row.name} bottom stays on screen`).toBeLessThanOrEqual(
        VIEWPORT.height,
      );
    }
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
    const rowWidth = (SLOT_COUNT - 1) * HAND_STEP + CARD_WIDTH;
    for (const band of [layout.hand, layout.adversaryHand]) {
      expect(band.center.x - rowWidth / 2).toBeGreaterThanOrEqual(0);
      expect(band.center.x + rowWidth / 2).toBeLessThanOrEqual(VIEWPORT.width);
    }
  });
});
