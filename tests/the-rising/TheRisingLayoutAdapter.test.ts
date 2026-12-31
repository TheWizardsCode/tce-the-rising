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
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import {
  THE_RISING_LAYOUT,
  THE_RISING_VIEWPORT,
  arenaRowCentres,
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
  resolveArenaAdversaryRowAnchor,
  resolveArenaBackdropAnchor,
  resolveArenaPlayerRowAnchor,
  resolveEndTurnAnchor,
  resolveZoneBounds,
  BOARD_SLOT_CARD_SLACK_MARGIN_PX,
  RISING_STACK_FAN_MAX_SPREAD_PX,
  RISING_STACK_FAN_MIN_OFFSET_PX,
  RISING_STACK_FAN_PREFERRED_OFFSET_PX,
  boardSlotCellWidth,
  boardSlotFanSpreadLimit,
  boardSlotHorizontalSlack,
  targetChevronY,
  boardRowGeometry,
  boardSlotGap,
  boardSlotFanBudget,
  stackFanSpreads,
  supportPreviewFanBudget,
  stackMemberRaise,
  RISING_CARD_RAISE_LIFT_PX,
  RISING_STACK_BADGE_STEP_PX,
  RISING_STACK_FAN_BAND_MARGIN_PX,
  RISING_STACK_FAN_SEPARATION_PX,
  RISING_STACK_FAN_STEP_SCALE,
  RISING_STACK_TILT_MAX_DEGREES,
  tiltedCardHalfWidth,
  stackFanOffsets,
} from '../../src/scenes/TheRisingLayoutAdapter';
import {
  RISING_CARD_RAISE_DEPTH,
  RISING_FACE_OFF_DEPTH,
  RISING_SLOT_TARGET_CHEVRON_DEPTH,
  RISING_SLOT_TARGET_GLOW_DEPTH,
} from '../../src/scenes/TheRisingConstants';
import {
  CARD_BOARD_STACK_OFFSET_RATIO,
  CARD_FACE_HEIGHT,
  CARD_FACE_WIDTH,
} from '../../src/scenes/TheRisingCardFace';
import { layoutCardPositions } from '../../core/src/ui/layoutCardPositions';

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
    // The discard slice (RISE-0MVLJDY46000S9I7 AC1): both per-side discard
    // piles ship as first-class zones.
    expect(zoneNames).toContain('discard');
    expect(zoneNames).toContain('adversaryDiscard');
    // The End turn button ships its own zone directly above the player's
    // discard pile (RISE-0MXN027SG002QVJ9, producer review 2026-12-28).
    expect(zoneNames).toContain('endTurn');
    // Retired zones never ship (AC4): no conversation overlay, no
    // timeline/adversary-row bands, no separate memory/insight anchors.
    expect(zoneNames).not.toContain('conversationOverlay');
    expect(zoneNames).not.toContain('timeline');
    expect(zoneNames).not.toContain('adversaryRow');
    // The retired centred turn bar (the button's first placement) never ships.
    expect(zoneNames).not.toContain('turnBar');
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

  describe('endTurn.center anchor — the End turn button above the discard pile (RISE-0MXN027SG002QVJ9, producer review 2026-12-28)', () => {
    /** The normalised anchor the shipped document must place the button on. */
    const END_TURN_CENTER_X = 0.94;
    const END_TURN_CENTER_Y = 0.7065;

    it('ships a normalised endTurn.center anchor and no hud.endTurn anchor', () => {
      const anchor = THE_RISING_LAYOUT.zones.endTurn?.anchors?.center;
      expect(anchor).toBeDefined();
      expect(anchor!.x).toBeGreaterThanOrEqual(0);
      expect(anchor!.x).toBeLessThanOrEqual(1);
      expect(anchor!.y).toBeGreaterThanOrEqual(0);
      expect(anchor!.y).toBeLessThanOrEqual(1);
      // The button left the HUD band for the gap above the discard pile.
      expect(THE_RISING_LAYOUT.zones.hud?.anchors?.endTurn).toBeUndefined();
    });

    for (const size of [
      { name: 'canonical 1280×720', width: 1280, height: 720 },
      { name: 'wide 1920×1080', width: 1920, height: 1080 },
    ]) {
      it(`resolves endTurn.center from the document anchor at ${size.name}`, () => {
        const viewport = { width: size.width, height: size.height };
        const resolved = resolveEndTurnAnchor('center', viewport);
        const layout = createTheRisingLayout(THE_RISING_LAYOUT, viewport);

        // Positioned from the normalised document anchor, never a pixel constant.
        expect(resolved).toEqual({
          x: END_TURN_CENTER_X * viewport.width,
          y: END_TURN_CENTER_Y * viewport.height,
        });
        expect(layout.endTurn.center).toEqual(resolved);

        // The anchor sits inside its own band.
        const bounds = resolveZoneBounds('endTurn', viewport);
        expect(resolved.x).toBeGreaterThan(bounds.x ?? 0);
        expect(resolved.x).toBeLessThan((bounds.x ?? 0) + (bounds.width ?? 0));
        expect(resolved.y).toBeGreaterThan(bounds.y ?? 0);
        expect(resolved.y).toBeLessThan((bounds.y ?? 0) + (bounds.height ?? 0));
      });

      it(`places the End turn anchor above the player discard pile at ${size.name}`, () => {
        const viewport = { width: size.width, height: size.height };
        const layout = createTheRisingLayout(THE_RISING_LAYOUT, viewport);
        const halfCard = CARD_FACE_HEIGHT / 2;

        // Horizontally centred on the discard pile's column (producer review
        // 2026-12-28: the button sits to the right, above the discard pile).
        expect(layout.endTurn.center.x).toBeCloseTo(layout.discard.center.x, 5);
        expect(layout.endTurn.center.x).toBeGreaterThan(layout.hand.right.x);

        // Above the discard pile's top edge, below the timeline row's bottom
        // edge, and clear of the HUD band at the top of the screen.
        const discardTop = layout.discard.center.y - halfCard;
        const timelineBottom = layout.board.center.y + halfCard;
        expect(layout.endTurn.center.y).toBeLessThan(discardTop);
        expect(layout.endTurn.center.y).toBeGreaterThan(timelineBottom);
        expect(layout.endTurn.center.y).toBeGreaterThan(layout.hud.left.y);
      });
    }

    it('falls back to the viewport-relative anchor when the document omits the endTurn zone', () => {
      const { endTurn: _omitted, ...zones } = THE_RISING_LAYOUT.zones;
      const stripped: typeof THE_RISING_LAYOUT = {
        ...THE_RISING_LAYOUT,
        zones,
      };
      expect(createTheRisingLayout(stripped, VIEWPORT).endTurn.center).toEqual({
        x: END_TURN_CENTER_X * VIEWPORT.width,
        y: END_TURN_CENTER_Y * VIEWPORT.height,
      });
    });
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

  it('spreads five enlarged slots across the board band with a reserved end margin', () => {
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
    const slots = boardSlotCentres(layout.board, SLOT_COUNT);
    const geometry = boardRowGeometry(layout.board, SLOT_COUNT);

    // The row is inset from each band edge by the reserved end margin (≈48 px),
    // so an end-slot fan has room to spread (RISE-0MVWVW3J8003QBCX).
    expect(geometry.marginLeft).toBeCloseTo(48, 5);
    expect(geometry.marginRight).toBeCloseTo(48, 5);

    for (let slot = 1; slot < slots.length; slot += 1) {
      expect(slots[slot].x).toBeGreaterThan(slots[slot - 1].x);
      // Even pitch across the spread row.
      expect(slots[slot].x - slots[slot - 1].x).toBeCloseTo(geometry.pitch, 5);
      // No overlap between adjacent slot rectangles.
      expect(slots[slot].x - CARD_WIDTH / 2).toBeGreaterThan(slots[slot - 1].x + CARD_WIDTH / 2);
    }

    const rowLeft = slots[0].x - CARD_WIDTH / 2;
    const rowRight = slots[slots.length - 1].x + CARD_WIDTH / 2;
    expect(rowLeft).toBeGreaterThanOrEqual(layout.board.bounds.x ?? 0);
    expect(rowRight).toBeLessThanOrEqual(rectRight(layout.board.bounds));

    // The row really uses the wide board band: five enlarged slots span more
    // than the retired 540 px envelope (AC4) and now fill most of the band.
    expect(rowRight - rowLeft).toBeGreaterThanOrEqual(600);
    expect(rowRight - rowLeft).toBeGreaterThanOrEqual(0.85 * (layout.board.bounds.width ?? 0));
    // ... and starts clear of the player's draw-deck pile.
    expect(rowLeft).toBeGreaterThanOrEqual(layout.drawDeck.center.x + CARD_WIDTH / 2 + 8);
  });

  it('centres the timeline row and its band on the viewport midpoint', () => {
    // RISE-0MW0UUYAT008JYDD: the row used to sit ≈96 px right of centre because
    // its band started flush against the right viewport edge. The row and the
    // band it spreads across are now centred, with only the offset changing.
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
    const geometry = boardRowGeometry(layout.board, SLOT_COUNT);
    const viewportMidpoint = VIEWPORT.width / 2;

    // The row envelope's midpoint is the viewport midpoint (x = 640 ± 1 px).
    const rowMidpoint = (geometry.envelopeLeft + geometry.envelopeRight) / 2;
    expect(Math.abs(rowMidpoint - viewportMidpoint)).toBeLessThanOrEqual(1);

    // The band it spreads across is centred too, so the row is symmetric inside
    // its own band rather than merely translated within an off-centre rect.
    const boundsMidpoint =
      (layout.board.bounds.x ?? 0) + (layout.board.bounds.width ?? 0) / 2;
    expect(Math.abs(boundsMidpoint - viewportMidpoint)).toBeLessThanOrEqual(1);
    expect(Math.abs(layout.board.center.x - viewportMidpoint)).toBeLessThanOrEqual(1);

    // Only the offset moved: the approved pitch and reserved end margins hold.
    expect(geometry.pitch).toBeCloseTo(198.4, 5);
    expect(geometry.marginLeft).toBeCloseTo(48, 5);
    expect(geometry.marginRight).toBeCloseTo(48, 5);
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

  it('seats a full-capacity hand as a straight, non-overlapping row inside the band', () => {
    // RISE-0MVTTFYF900241LO: the hand is a straight, non-overlapping row (only
    // a board slot's stack fans). The row steps by one card width plus the
    // shipped gap, so neighbours never overlap and the whole capacity row fits
    // the band's usable width without compression.
    const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);
    for (const band of [layout.hand, layout.adversaryHand]) {
      const rowWidth = CARD_WIDTH + (SLOT_COUNT - 1) * HAND_STEP;
      // No overlap: the step exceeds the card width by the gap.
      expect(HAND_STEP).toBeGreaterThan(CARD_WIDTH);
      expect(HAND_STEP - CARD_WIDTH).toBeCloseTo(CARD_GAP, 5);
      // The full row fits the band, so it never compresses (and never fans).
      expect(rowWidth).toBeLessThanOrEqual(band.maxWidth + 0.001);
      // Centred on the band, the row stays inside the band's bounds.
      const left = band.center.x - rowWidth / 2;
      const right = band.center.x + rowWidth / 2;
      expect(left).toBeGreaterThanOrEqual((band.bounds.x ?? 0) - 0.001);
      expect(right).toBeLessThanOrEqual(rectRight(band.bounds) + 0.001);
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
    const rowWidth = (SLOT_COUNT - 1) * HAND_STEP + CARD_WIDTH;
    for (const band of [layout.hand, layout.adversaryHand]) {
      expect(band.center.x - rowWidth / 2).toBeGreaterThanOrEqual(0);
      expect(band.center.x + rowWidth / 2).toBeLessThanOrEqual(VIEWPORT.width);
    }
  });
});

// ── Discard piles (RISE-0MVLJDY46000S9I7 AC1, RISE-0MX5UZAX4001TQ8K AC1–AC3) ──
//
// The discard slice adds a face-up discard pile per side, and
// RISE-0MX5UZAX4001TQ8K moved both piles out of the left-hand deck column into
// the far-right band of their own row: the bottom row reads
// `deck → hand → discard`, with a visible gap between the hand and the pile and
// a comfortable margin from the screen edge. Both must be required zones in the
// shipped document, resolve from the document's anchors (never hard-coded
// pixels) and degrade to a viewport-relative anchor when a zone is missing.

/**
 * The discard anchor the shipped document must place both piles on (AC1/AC3).
 *
 * The piles sit in the far-right margin of their own row (producer review
 * 2026-12-28, RISE-0MXN027SG002QVJ9): a pile's card is the same distance from
 * the screen edge as the row's draw deck is from the other edge, so the anchor
 * mirrors the deck's `x` 0.06 at 0.94.
 */
const DISCARD_CENTER_X = 0.94;
/** The deck anchor both draw decks sit on — mirrored by the discard piles. */
const DECK_CENTER_X = 0.06;
/** A full hand's rightmost card edge — the player/adversary hand band's `right`. */
const HAND_RIGHT_EDGE_PX = 0.7734375 * VIEWPORT.width;
/** Minimum clear space between a full hand and the pile. */
const DISCARD_CLEARANCE_PX = 40;

describe('TheRisingLayoutAdapter — discard piles (AC1)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);

  it('lists both discard zones as required zones in the shipped document', () => {
    expect(THE_RISING_LAYOUT.requiredZones).toContain('discard');
    expect(THE_RISING_LAYOUT.requiredZones).toContain('adversaryDiscard');
  });

  it('positions both discard piles from the layout document right of their hands', () => {
    const playerDiscard = resolveDiscardAnchor('center', VIEWPORT);
    const adversaryDiscard = resolveAdversaryDiscardAnchor('center', VIEWPORT);

    // Each pile sits in the far-right margin of its own row at 0.94 — the
    // mirror of the 0.06 deck column — and level with its hand: the bottom row
    // reads deck → hand → discard (RISE-0MX5UZAX4001TQ8K AC1/AC3).
    expect(playerDiscard).toEqual({
      x: DISCARD_CENTER_X * VIEWPORT.width,
      y: 0.88 * VIEWPORT.height,
    });
    expect(adversaryDiscard).toEqual({
      x: DISCARD_CENTER_X * VIEWPORT.width,
      y: 0.1861 * VIEWPORT.height,
    });

    // Right of its own hand, same row, and still right of its own draw deck.
    expect(playerDiscard.x).toBeGreaterThan(layout.hand.right.x);
    expect(playerDiscard.y).toBeCloseTo(layout.hand.center.y, 5);
    expect(adversaryDiscard.x).toBeGreaterThan(layout.adversaryHand.right.x);
    expect(adversaryDiscard.y).toBeCloseTo(layout.adversaryHand.center.y, 5);
    expect(playerDiscard.x).toBeGreaterThan(layout.drawDeck.center.x);
    expect(adversaryDiscard.x).toBeGreaterThan(layout.adversaryDeck.center.x);
  });

  it('leaves a visible gap from a full hand for both piles', () => {
    // Measured against the rendered card face: the pile's left edge must clear
    // a full five-card hand's rightmost card (the hand band's `right` anchor)
    // — AC2 (player) and AC3 (adversary).
    for (const [side, center] of [
      ['player', layout.discard.center],
      ['adversary', layout.adversaryDiscard.center],
    ] as const) {
      const handRight = side === 'player' ? layout.hand.right.x : layout.adversaryHand.right.x;
      expect(handRight, `${side} hand right edge`).toBeCloseTo(HAND_RIGHT_EDGE_PX, 5);
      expect(center.x - CARD_WIDTH / 2 - handRight, `${side} hand→discard gap`).toBeGreaterThanOrEqual(
        DISCARD_CLEARANCE_PX,
      );
    }
  });

  it('mirrors each pile to the opposite screen edge of its own draw deck', () => {
    // Producer review 2026-12-28 (RISE-0MXN027SG002QVJ9): the pile's card sits
    // the same distance from the right screen edge as that row's draw deck sits
    // from the left edge — so the bottom row's pile matches the player deck's
    // left margin and the top row's pile matches the adversary deck's.
    for (const [side, deck, center] of [
      ['player', layout.drawDeck.center, layout.discard.center],
      ['adversary', layout.adversaryDeck.center, layout.adversaryDiscard.center],
    ] as const) {
      const deckLeftMargin = deck.x - CARD_WIDTH / 2;
      const pileRightMargin = VIEWPORT.width - (center.x + CARD_WIDTH / 2);
      expect(deckLeftMargin, `${side} deck left margin`).toBeGreaterThan(0);
      expect(pileRightMargin, `${side} pile right margin`).toBeCloseTo(deckLeftMargin, 5);
      expect(center.x).toBeCloseTo((1 - DECK_CENTER_X) * VIEWPORT.width, 5);
    }
  });

  it('re-centres both discard rects on their far-right anchors', () => {
    // The zone rects follow the anchors: a 0.12-wide rect centred on 0.94 sits
    // fully inside the viewport (x 0.88 … 1.0).
    for (const zone of ['discard', 'adversaryDiscard'] as const) {
      const bounds = resolveZoneBounds(zone, VIEWPORT);
      const centre = resolveAnchor(zone, 'center', VIEWPORT);
      expect(centre.x).toBeCloseTo(DISCARD_CENTER_X * VIEWPORT.width, 5);
      expect(bounds.x + (bounds.width ?? 0) / 2).toBeCloseTo(centre.x, 5);
      expect(bounds.x).toBeCloseTo(0.88 * VIEWPORT.width, 5);
      expect(bounds.width).toBeCloseTo(0.12 * VIEWPORT.width, 5);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + (bounds.width ?? 0)).toBeLessThanOrEqual(VIEWPORT.width);
    }
    // Only the horizontal position changed: the piles stay level with their hands.
    expect(resolveDiscardAnchor('center', VIEWPORT).y).toBeCloseTo(0.88 * VIEWPORT.height, 5);
    expect(resolveAdversaryDiscardAnchor('center', VIEWPORT).y).toBeCloseTo(
      0.1861 * VIEWPORT.height,
      5,
    );
  });

  it('composes the discard piles into the resolved layout', () => {
    expect(layout.discard.center).toEqual(resolveDiscardAnchor('center', VIEWPORT));
    expect(layout.discard.bounds.width).toBeGreaterThan(0);
    expect(layout.adversaryDiscard.center).toEqual(
      resolveAdversaryDiscardAnchor('center', VIEWPORT),
    );
    expect(layout.adversaryDiscard.bounds.width).toBeGreaterThan(0);

    // The far-right piles still clear their draw decks by the full row width
    // (the two are drawn as separate, readable piles, not stacked).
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
      x: DISCARD_CENTER_X * wide.width,
      y: 0.88 * wide.height,
    });
    expect(wideLayout.adversaryDiscard.center).toEqual({
      x: DISCARD_CENTER_X * wide.width,
      y: 0.1861 * wide.height,
    });
    // Scaling keeps the piles right of their hands at any width.
    expect(wideLayout.discard.center.x).toBeGreaterThan(wideLayout.hand.right.x);
    expect(wideLayout.adversaryDiscard.center.x).toBeGreaterThan(
      wideLayout.adversaryHand.right.x,
    );
  });

  it('falls back to a viewport-relative anchor when a discard zone is missing', () => {
    // A document that predates the discard zones still resolves both piles on
    // the far right of their rows (AC4): the adapter's fallback anchors mirror
    // the shipped positions.
    const zones: Record<string, (typeof THE_RISING_LAYOUT.zones)[string]> = {
      ...THE_RISING_LAYOUT.zones,
    };
    delete zones.discard;
    delete zones.adversaryDiscard;
    const stripped = { ...THE_RISING_LAYOUT, zones, requiredZones: [] };

    const player = resolveAnchor('discard', 'center', VIEWPORT, stripped);
    const adversary = resolveAnchor('adversaryDiscard', 'center', VIEWPORT, stripped);
    expect(player).toEqual({
      x: DISCARD_CENTER_X * VIEWPORT.width,
      y: 0.88 * VIEWPORT.height,
    });
    expect(adversary).toEqual({
      x: DISCARD_CENTER_X * VIEWPORT.width,
      y: 0.1861 * VIEWPORT.height,
    });
    // The fallback keeps the piles right of their hands too (AC4).
    expect(player.x).toBeGreaterThan(0.7734375 * VIEWPORT.width);
    expect(adversary.x).toBeGreaterThan(0.7734375 * VIEWPORT.width);

    // The fallback bounds stay on screen and card-sized-or-larger.
    for (const zone of ['discard', 'adversaryDiscard']) {
      const bounds = resolveZoneBounds(zone, VIEWPORT, stripped);
      expect(bounds.x).toBe(0);
      expect(bounds.width).toBe(VIEWPORT.width);
      expect(bounds.height).toBeGreaterThan(0);
    }
  });
});

// ── Discard pile documentation (RISE-0MX5UZAX4001TQ8K AC6) ──────
//
// The layout move is only complete when the player-facing prose agrees with the
// shipped geometry: each pile sits to the **right of its own hand**, never
// "beside the deck" in the old left-hand deck column. The reference README and
// the in-game help copy are read here so a later layout change cannot leave the
// prose describing the arrangement the move replaced.

function readRepoFile(relativePath: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)),
    'utf8',
  );
}

const README = readRepoFile('README.md');
const HELP_COPY = readRepoFile('src/help-content.json');

/** Every string value in the in-game help document, joined for phrase matching. */
function helpCopyText(): string {
  const parsed = JSON.parse(HELP_COPY) as { sections?: { heading?: string; body?: string }[] };
  return (parsed.sections ?? [])
    .map((section) => `${section.heading ?? ''}\n${section.body ?? ''}`)
    .join('\n');
}

describe('TheRisingLayoutAdapter — discard pile documentation (AC6)', () => {
  it('never describes a discard pile as sitting beside the deck', () => {
    for (const [source, text] of [
      ['README.md', README],
      ['src/help-content.json', helpCopyText()],
    ] as const) {
      // The piles left the left-hand deck column, so any surviving "beside the
      // deck" phrasing contradicts the shipped anchors (AC1/AC3).
      expect(text, source).not.toMatch(/discard pile[^.\n]{0,40}beside (?:your|the) deck/i);
    }
  });

  it('describes the player discard pile as sitting right of the hand', () => {
    // The README's turn-step prose and the in-game help glossary both named the
    // old arrangement; both now name the new one.
    expect(README).toMatch(/click your \*\*discard pile\*\*\s*\(to the right of your hand\)/);
    expect(README).toMatch(
      /Each side's face-up discard pile sits to the \*\*right\*\* of its own hand/,
    );
    expect(helpCopyText()).toMatch(/click your discard pile to the right of your hand/);
    expect(helpCopyText()).toMatch(
      /\[ Discard pile \]: Your face-up discard pile to the right of your hand\./,
    );
  });
});

// ── Arena stage (RISE-0MWGQJQK7007M6W3, parent AC1/AC2) ──────
//
// Every face-off resolution presents on a full-screen arena: a black backdrop
// with a two-tone border and two opposing rows of contesting cards (adversary
// row above, player row below). The backdrop zone and both row zones must be
// required zones in the shipped document, resolve from the document's anchors
// (never hard-coded pixels) and degrade to viewport-relative anchors when
// missing.

describe('TheRisingLayoutAdapter — arena stage (AC1/AC2)', () => {
  const layout = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT);

  it('lists the backdrop and both row zones as required in the shipped document', () => {
    expect(THE_RISING_LAYOUT.requiredZones).toContain('arena');
    expect(THE_RISING_LAYOUT.requiredZones).toContain('arenaAdversaryRow');
    expect(THE_RISING_LAYOUT.requiredZones).toContain('arenaPlayerRow');
  });

  it('centres the backdrop on the full viewport', () => {
    const backdrop = resolveArenaBackdropAnchor('backdrop', VIEWPORT);
    expect(backdrop).toEqual({
      x: 0.5 * VIEWPORT.width,
      y: 0.5 * VIEWPORT.height,
    });
    // The arena zone covers the whole viewport so the stage can obscure the
    // entire tableau (parent AC1: “full-screen”).
    const bounds = resolveZoneBounds('arena', VIEWPORT);
    expect(bounds.x).toBe(0);
    expect(bounds.y).toBe(0);
    expect(bounds.width).toBe(VIEWPORT.width);
    expect(bounds.height).toBe(VIEWPORT.height);
  });

  it('places the adversary row above the player row', () => {
    const adversary = resolveArenaAdversaryRowAnchor('center', VIEWPORT);
    const player = resolveArenaPlayerRowAnchor('center', VIEWPORT);

    // The two opposing rows: adversary above, player below (matching the
    // two-tone border — adversary orange on top, player green below).
    expect(adversary.y).toBeLessThan(player.y);
    expect(adversary.y).toBeLessThan(VIEWPORT.height / 2);
    expect(player.y).toBeGreaterThan(VIEWPORT.height / 2);

    // Both rows mirror the board band's horizontal envelope, so an arena row
    // and a board row seat the same card pitch.
    expect(adversary.x).toBe(player.x);
    expect(adversary.x).toEqual({ x: 0.5 * VIEWPORT.width, y: adversary.y }.x);
  });

  it('composes both arena rows as band layouts with left < centre < right', () => {
    for (const row of [layout.arena.adversaryRow, layout.arena.playerRow]) {
      expect(row.left.x).toBeLessThan(row.center.x);
      expect(row.center.x).toBeLessThan(row.right.x);
      expect(row.maxWidth).toBeGreaterThan(0);
      expect(row.bounds.height).toBeGreaterThan(0);
    }
    expect(layout.arena.adversaryRow.center.y).toBeLessThan(
      layout.arena.playerRow.center.y,
    );
    expect(layout.arena.backdrop.center).toEqual({
      x: 0.5 * VIEWPORT.width,
      y: 0.5 * VIEWPORT.height,
    });
  });

  it('scales both arena rows with the viewport (no hard-coded pixels)', () => {
    const wide = { width: 1920, height: 1080 };
    const wideLayout = createTheRisingLayout(THE_RISING_LAYOUT, wide);
    expect(wideLayout.arena.adversaryRow.center.y).toEqual(0.3 * wide.height);
    expect(wideLayout.arena.playerRow.center.y).toEqual(0.7 * wide.height);
    expect(wideLayout.arena.backdrop.center).toEqual({
      x: 0.5 * wide.width,
      y: 0.5 * wide.height,
    });
  });

  it('falls back to viewport-relative anchors when the arena zones are missing', () => {
    const zones: Record<string, (typeof THE_RISING_LAYOUT.zones)[string]> = {
      ...THE_RISING_LAYOUT.zones,
    };
    delete zones.arena;
    delete zones.arenaAdversaryRow;
    delete zones.arenaPlayerRow;
    const stripped = { ...THE_RISING_LAYOUT, zones, requiredZones: [] };

    const backdrop = resolveAnchor('arena', 'backdrop', VIEWPORT, stripped);
    const adversary = resolveAnchor('arenaAdversaryRow', 'center', VIEWPORT, stripped);
    const player = resolveAnchor('arenaPlayerRow', 'center', VIEWPORT, stripped);
    expect(backdrop).toEqual({
      x: 0.5 * VIEWPORT.width,
      y: 0.5 * VIEWPORT.height,
    });
    expect(adversary.y).toBeLessThan(player.y);
  });

  it('derives even-spaced row targets for the contesting cards from the row bands (AC2)', () => {
    const adversary = arenaRowCentres(layout.arena.adversaryRow, 2);
    const player = arenaRowCentres(layout.arena.playerRow, 2);

    // Two contesting cards seat one centre per card, left → right, on the
    // row's centre line; the two rows stand opposite one another (adversary
    // above, player below).
    expect(adversary).toHaveLength(2);
    expect(player).toHaveLength(2);
    expect(adversary[0]!.x).toBeLessThan(adversary[1]!.x);
    expect(player[0]!.x).toBeLessThan(player[1]!.x);
    expect(adversary[0]!.y).toBe(adversary[1]!.y);
    expect(player[0]!.y).toBe(player[1]!.y);
    expect(adversary[0]!.y).toBeLessThan(player[0]!.y);
  });

  it('scales the arena row targets with the viewport (no hard-coded pixels)', () => {
    const wide = createTheRisingLayout(THE_RISING_LAYOUT, { width: 1920, height: 1080 });
    const adversary = arenaRowCentres(wide.arena.adversaryRow, 2);
    // A single row sits on its centre line, so both cards share the row's y
    // (0.3 × 1080 = 324 at the wide viewport) while their x spreads evenly.
    expect(adversary[0]!.y).toBeGreaterThan(0);
    expect(adversary[0]!.y).toBe(adversary[1]!.y);
    expect(adversary[0]!.y).toBeCloseTo(0.3 * wide.viewport.height, 5);
    expect(adversary[0]!.x).toBeLessThan(adversary[1]!.x);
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

  it('collapses members past the floor onto the outermost offset, leaving the depth to the tooltip summary', () => {
    const offsets = stackFanOffsets(30);
    const distinct = new Set(offsets.map((offset) => offset.toFixed(3)));
    // The fan's footprint stops growing with depth: a 40-card stack occupies no
    // more distinct positions than a 30-card one, and never more than the
    // spread / floor arithmetic allows, because the surplus members pile up on
    // the outermost offset (the top card's tooltip summary states the true
    // depth).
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

// ── Timeline row envelope (RISE-0MVWVW3J8003QBCX) ─────────────
//
// The five timeline slots used to be packed into 692 px of the board band's
// 1088 px. The row now fills the band, inset by a reserved end margin at each
// side so a fanned/tilted stack on an end slot never runs off the row. Every
// expectation below is derived from the resolved band (never a hard-coded
// screen pixel): the target anchors are supplied as the SLL document the
// implementation will ship.

describe('TheRisingLayoutAdapter — timeline row envelope (RISE-0MVWVW3J8003QBCX)', () => {
  /** The reserved end margin, as a fraction of the 1280 px viewport width. */
  const TARGET_LEFT_ANCHOR = 0.1125; // x = 144 at 1280
  const TARGET_RIGHT_ANCHOR = 0.8875; // x = 1136 at 1280

  /** A copy of the shipped document with the target board row anchors. */
  function targetDocument(): typeof THE_RISING_LAYOUT {
    const board = THE_RISING_LAYOUT.zones.board!;
    return {
      ...THE_RISING_LAYOUT,
      zones: {
        ...THE_RISING_LAYOUT.zones,
        board: {
          ...board,
          anchors: {
            ...(board.anchors ?? {}),
            left: { x: TARGET_LEFT_ANCHOR, y: 0.533 },
            center: { x: (TARGET_LEFT_ANCHOR + TARGET_RIGHT_ANCHOR) / 2, y: 0.533 },
            right: { x: TARGET_RIGHT_ANCHOR, y: 0.533 },
          },
        },
      },
    };
  }

  const layout = createTheRisingLayout(targetDocument(), VIEWPORT);
  const geometry = boardRowGeometry(layout.board, SLOT_COUNT);

  it('spreads five slot centres evenly across the band, inset by the reserved margin', () => {
    const boundsLeft = layout.board.bounds.x ?? 0;
    const boundsRight = boundsLeft + (layout.board.bounds.width ?? 0);

    // The row envelope is the band inset by ≈48 px per side (144 → 1136).
    expect(geometry.marginLeft).toBeCloseTo(48, 5);
    expect(geometry.marginRight).toBeCloseTo(48, 5);
    expect(geometry.envelopeLeft).toBeCloseTo(144, 5);
    expect(geometry.envelopeRight).toBeCloseTo(1136, 5);

    // Pitch ≈198.4 px: (1088 − 2 × 48) / 5.
    expect(geometry.pitch).toBeCloseTo(198.4, 5);
    expect(geometry.centres).toHaveLength(SLOT_COUNT);
    for (let slot = 0; slot < SLOT_COUNT; slot += 1) {
      expect(geometry.centres[slot].x).toBeCloseTo(144 + 198.4 * (slot + 0.5), 5);
      expect(geometry.centres[slot].y).toBeCloseTo(layout.board.center.y, 5);
    }

    // Every centre is inside the band, and its card-sized placeholder never
    // overlaps a neighbour (pitch > card width).
    for (let slot = 1; slot < SLOT_COUNT; slot += 1) {
      expect(geometry.centres[slot].x - geometry.centres[slot - 1].x).toBeGreaterThan(
        CARD_WIDTH,
      );
    }
    expect(geometry.centres[0].x - CARD_WIDTH / 2).toBeGreaterThanOrEqual(boundsLeft);
    expect(
      geometry.centres[SLOT_COUNT - 1].x + CARD_WIDTH / 2,
    ).toBeLessThanOrEqual(boundsRight);
  });

  it('tiles the row envelope edge to edge so every drawn slot is hittable', () => {
    // The drop-cell width is max(card width, pitch) — the shipped tiling rule.
    const cellWidth = Math.max(CARD_WIDTH, geometry.pitch);
    const firstLeft = geometry.centres[0].x - cellWidth / 2;
    const lastRight = geometry.centres[SLOT_COUNT - 1].x + cellWidth / 2;

    // The cells cover the envelope exactly, with no drawn-but-unhittable strip.
    expect(firstLeft).toBeCloseTo(geometry.envelopeLeft, 5);
    expect(lastRight).toBeCloseTo(geometry.envelopeRight, 5);

    // Contiguous: adjacent cells share an edge (no gap between them).
    for (let slot = 1; slot < SLOT_COUNT; slot += 1) {
      const previousRight = geometry.centres[slot - 1].x + cellWidth / 2;
      const thisLeft = geometry.centres[slot].x - cellWidth / 2;
      expect(thisLeft).toBeCloseTo(previousRight, 5);
    }
  });

  it('keeps a fanned, tilted end-slot stack ≥ 10 px inside the band edge', () => {
    // The fan spends the inter-card gap minus a small inter-slot separation; a
    // tilted card's corners travel ≈5.5 px further than its axis-aligned box.
    const FAN_SEPARATION = 6;
    const TILT_OVERHANG = 5.5;
    const gap = geometry.pitch - CARD_WIDTH;
    const fanBudget = gap - FAN_SEPARATION;
    const boundsLeft = layout.board.bounds.x ?? 0;

    const leftmostCardEdge = geometry.centres[0].x - fanBudget - CARD_WIDTH / 2 - TILT_OVERHANG;
    expect(leftmostCardEdge - boundsLeft).toBeGreaterThanOrEqual(10);
    // The reserved margin is what makes that clearance possible.
    expect(geometry.marginLeft).toBeGreaterThanOrEqual(10);
  });

  it('derives the same contract from the resolved band at a custom viewport', () => {
    const wide = { width: 1920, height: 1080 };
    const wideLayout = createTheRisingLayout(targetDocument(), wide);
    const wideGeometry = boardRowGeometry(wideLayout.board, SLOT_COUNT);
    const boundsLeft = wideLayout.board.bounds.x ?? 0;
    const boundsRight = boundsLeft + (wideLayout.board.bounds.width ?? 0);

    // The margins and pitch scale with the band: (0.85 × 1920) − 2 × margin
    // over five slots, with the same reserved 48/1280 fraction.
    const expectedMargin = 48 * (wide.width / VIEWPORT.width);
    expect(wideGeometry.marginLeft).toBeCloseTo(expectedMargin, 5);
    expect(wideGeometry.pitch).toBeCloseTo(
      ((boundsRight - boundsLeft) - 2 * expectedMargin) / SLOT_COUNT,
      5,
    );
    // No placeholder overlaps a neighbour, and the row stays inside the band.
    for (let slot = 1; slot < SLOT_COUNT; slot += 1) {
      expect(wideGeometry.centres[slot].x - wideGeometry.centres[slot - 1].x).toBeGreaterThan(
        CARD_WIDTH,
      );
    }
    expect(wideGeometry.centres[0].x - CARD_WIDTH / 2).toBeGreaterThanOrEqual(boundsLeft);
    expect(wideGeometry.centres[SLOT_COUNT - 1].x + CARD_WIDTH / 2).toBeLessThanOrEqual(
      boundsRight,
    );
  });
});

// ── Tilted, gap-sized stack fan (RISE-0MVWVW3J8003QBCX) ──────
//
// The board stack fan used to spend half the slot cell's slack, never tilted,
// so a covered member's top-left strength badge was hidden. The fan is now
// sized to the inter-card gap of the spread row, its step floored at the
// badge's horizontal extent, and each member tilts (top member upright).

describe('TheRisingLayoutAdapter — centred stack fan geometry (RISE-0MW18QHGM008WCZG)', () => {
  const TARGET_LEFT_ANCHOR = 0.1125; // x = 144 at 1280
  const TARGET_RIGHT_ANCHOR = 0.8875; // x = 1136 at 1280

  function targetBand() {
    const board = THE_RISING_LAYOUT.zones.board!;
    const doc: typeof THE_RISING_LAYOUT = {
      ...THE_RISING_LAYOUT,
      zones: {
        ...THE_RISING_LAYOUT.zones,
        board: {
          ...board,
          anchors: {
            ...(board.anchors ?? {}),
            left: { x: TARGET_LEFT_ANCHOR, y: 0.533 },
            center: { x: (TARGET_LEFT_ANCHOR + TARGET_RIGHT_ANCHOR) / 2, y: 0.533 },
            right: { x: TARGET_RIGHT_ANCHOR, y: 0.533 },
          },
        },
      },
    };
    return createTheRisingLayout(doc, VIEWPORT).board;
  }

  const band = targetBand();
  const geometry = boardRowGeometry(band, SLOT_COUNT);
  const budget = boardSlotFanBudget(band, SLOT_COUNT);
  const gap = boardSlotGap(band, SLOT_COUNT);
  const cellWidth = boardSlotCellWidth(band, SLOT_COUNT);
  const MAX_ANGLE = (RISING_STACK_TILT_MAX_DEGREES * Math.PI) / 180;
  const STEP_TARGET = RISING_STACK_BADGE_STEP_PX * RISING_STACK_FAN_STEP_SCALE;

  /** The horizontal half-extent of a card rotated by `angle` radians. */
  function tiltedHalfWidth(angle: number): number {
    return (CARD_WIDTH / 2) * Math.abs(Math.cos(angle)) + (CARD_HEIGHT / 2) * Math.abs(Math.sin(angle));
  }

  it('derives the fan budget from the slot cell, inter-card gap and band end margin', () => {
    // The three bounds at the shipped spread row, smallest wins. A centred fan
    // must stay inside its own slot cell on both sides, so the cell bound
    // (≈40.8 px) is what the fan actually gets.
    expect(gap).toBeCloseTo(66.4, 5);
    expect(gap - RISING_STACK_FAN_SEPARATION_PX).toBeCloseTo(60.4, 5);
    expect(RISING_STACK_FAN_BAND_MARGIN_PX).toBe(10);
    expect(boardSlotFanSpreadLimit(cellWidth)).toBeCloseTo(40.8, 5);
    expect(budget).toBeCloseTo(boardSlotFanSpreadLimit(cellWidth), 5);
    expect(budget).toBeLessThan(gap - RISING_STACK_FAN_SEPARATION_PX);
    // The end-slot bound still leaves the outermost rotated corner the reserved
    // margin inside the band.
    const endSlotBudget =
      geometry.centres[0].x -
      (band.bounds.x ?? 0) -
      RISING_STACK_FAN_BAND_MARGIN_PX -
      tiltedHalfWidth(MAX_ANGLE);
    expect(endSlotBudget).toBeGreaterThan(budget);
    // At a narrower viewport the band, cell, gap and budget shrink accordingly.
    const narrow = { width: 1024, height: 576 };
    const narrowDoc: typeof THE_RISING_LAYOUT = {
      ...THE_RISING_LAYOUT,
      zones: {
        ...THE_RISING_LAYOUT.zones,
        board: {
          ...THE_RISING_LAYOUT.zones.board!,
          anchors: {
            ...(THE_RISING_LAYOUT.zones.board!.anchors ?? {}),
            left: { x: TARGET_LEFT_ANCHOR, y: 0.533 },
            center: { x: (TARGET_LEFT_ANCHOR + TARGET_RIGHT_ANCHOR) / 2, y: 0.533 },
            right: { x: TARGET_RIGHT_ANCHOR, y: 0.533 },
          },
        },
      },
    };
    const narrowBand = createTheRisingLayout(narrowDoc, narrow).board;
    expect(boardSlotGap(narrowBand, SLOT_COUNT)).toBeLessThan(gap);
    expect(boardSlotFanBudget(narrowBand, SLOT_COUNT)).toBeLessThan(budget);
  });

  it('keeps a single card on the slot centre and upright (no regression)', () => {
    expect(stackFanSpreads(0)).toEqual([]);
    expect(stackFanSpreads(1)).toEqual([{ offset: 0, angle: 0 }]);
  });

  it('fans two cards symmetrically about the slot centre with opposite tilts', () => {
    const [left, right] = stackFanSpreads(2, { budget });
    expect(left!.offset).toBeLessThan(0);
    expect(right!.offset).toBeGreaterThan(0);
    // Equal and opposite about the centre, with opposite tilts...
    expect(left!.offset).toBeCloseTo(-right!.offset, 9);
    expect(left!.angle).toBeCloseTo(-right!.angle, 9);
    // ...at the doubled badge step (the step target a shallow fan can afford).
    expect(right!.offset - left!.offset).toBeCloseTo(STEP_TARGET, 9);
    // The outermost members take the full 19° cap.
    expect(Math.abs(left!.angle)).toBeCloseTo(MAX_ANGLE, 9);
  });

  it('centres the middle member of an odd fan (0 offset, 0°) with equal/opposite outer pairs', () => {
    for (const depth of [3, 5]) {
      const spreads = stackFanSpreads(depth, { budget });
      expect(spreads).toHaveLength(depth);
      const middle = depth >> 1;
      // The middle member sits on the slot centre and is vertical.
      expect(spreads[middle]!.offset).toBe(0);
      expect(spreads[middle]!.angle).toBe(0);
      // The pairs either side are equal and opposite in offset and tilt.
      for (let step = 1; step <= middle; step += 1) {
        const left = spreads[middle - step]!;
        const right = spreads[middle + step]!;
        expect(left.offset).toBeCloseTo(-right.offset, 9);
        expect(left.angle).toBeCloseTo(-right.angle, 9);
      }
      // The outermost pair reaches the budget and the full tilt cap.
      expect(spreads[0]!.offset).toBeCloseTo(-budget, 9);
      expect(spreads[depth - 1]!.offset).toBeCloseTo(budget, 9);
      expect(Math.abs(spreads[0]!.angle)).toBeCloseTo(MAX_ANGLE, 9);
    }
  });

  it('fans an even depth as equal-and-opposite pairs with no centre member', () => {
    for (const depth of [2, 4]) {
      const spreads = stackFanSpreads(depth, { budget });
      expect(spreads).toHaveLength(depth);
      // Every member is off centre, in an equal-and-opposite pair.
      expect(spreads.some((spread) => spread.offset === 0)).toBe(false);
      for (let index = 0; index < depth / 2; index += 1) {
        const left = spreads[index]!;
        const right = spreads[depth - 1 - index]!;
        expect(left.offset).toBeCloseTo(-right.offset, 9);
        expect(left.angle).toBeCloseTo(-right.angle, 9);
        expect(left.offset).toBeLessThan(0);
        expect(right.offset).toBeGreaterThan(0);
      }
    }
  });

  it('takes its offsets from the core layoutCardPositions centred row', () => {
    // The requirement is that the fan reuses the engine's hand-layout maths, so
    // the expected row is the core helper's own output — not a second copy of
    // the arithmetic. The budget supplies the row's `maxWidth`, which is what
    // compresses a deeper fan.
    for (const depth of [1, 2, 3, 4, 5]) {
      const expected = layoutCardPositions({
        count: depth,
        cardWidth: CARD_WIDTH,
        gap: STEP_TARGET - CARD_WIDTH,
        centerX: 0,
        maxWidth: 2 * budget + CARD_WIDTH,
      }).positions;
      const actual = stackFanSpreads(depth, { budget }).map((spread) => spread.offset);
      expect(actual).toHaveLength(depth);
      for (let index = 0; index < depth; index += 1) {
        expect(actual[index]).toBeCloseTo(expected[index]!, 9);
      }
    }
  });

  it('tilts each member proportionally to its offset, capped at 19°', () => {
    // The core HandView rule: rotation is proportional to the offset from the
    // row centre, 0 at the centre and the cap at the outermost member.
    expect(RISING_STACK_TILT_MAX_DEGREES).toBe(19);
    for (const depth of [2, 3, 4, 5, 12]) {
      const spreads = stackFanSpreads(depth, { budget });
      expect(spreads).toHaveLength(depth);
      const halfSpan = Math.max(...spreads.map((spread) => Math.abs(spread.offset)));
      for (const { offset, angle } of spreads) {
        expect(Math.abs(offset)).toBeLessThanOrEqual(budget + 1e-9);
        expect(Math.abs(angle)).toBeLessThanOrEqual(MAX_ANGLE + 1e-12);
        expect(angle).toBeCloseTo((offset / halfSpan) * MAX_ANGLE, 9);
      }
    }
  });

  it('compresses deeper stacks onto the budget while staying centred and ordered', () => {
    for (const depth of [4, 5, 8, 20]) {
      const spreads = stackFanSpreads(depth, { budget });
      expect(spreads).toHaveLength(depth);
      // The outermost pair spends exactly the budget; deeper stacks close up.
      expect(spreads[0]!.offset).toBeCloseTo(-budget, 9);
      expect(spreads[depth - 1]!.offset).toBeCloseTo(budget, 9);
      // Offsets ascend left → right, so the members never collide.
      for (let index = 1; index < depth; index += 1) {
        expect(spreads[index]!.offset).toBeGreaterThan(spreads[index - 1]!.offset);
      }
      // Deep stacks step below the badge's extent — the fan closes up.
      const deepestStep = spreads[depth - 1]!.offset - spreads[depth - 2]!.offset;
      expect(deepestStep).toBeGreaterThan(0);
      expect(deepestStep).toBeLessThan(RISING_STACK_BADGE_STEP_PX);
    }
  });

  it('keeps every fan member inside its slot cell and clear of neighbouring slots at 1280×720', () => {
    // AC5: at the shipped geometry, a fan member's card face never leaves its
    // slot cell and its rotated footprint never overlaps a neighbouring slot's
    // card — checked on an end slot, a middle slot and the other end slot.
    const cellHalf = cellWidth / 2;
    for (const slot of [0, 2, SLOT_COUNT - 1]) {
      const centreX = geometry.centres[slot]!.x;
      for (const depth of [1, 2, 3, 4, 5]) {
        for (const { offset, angle } of stackFanSpreads(depth, { budget })) {
          // The card face stays inside the slot cell.
          expect(centreX + offset - CARD_WIDTH / 2).toBeGreaterThanOrEqual(
            centreX - cellHalf - 1e-9,
          );
          expect(centreX + offset + CARD_WIDTH / 2).toBeLessThanOrEqual(
            centreX + cellHalf + 1e-9,
          );
          // The rotated footprint stays clear of both neighbouring card faces.
          const leftEdge = centreX + offset - tiltedHalfWidth(angle);
          const rightEdge = centreX + offset + tiltedHalfWidth(angle);
          if (slot > 0) {
            const previousRight = geometry.centres[slot - 1]!.x + CARD_WIDTH / 2;
            expect(leftEdge).toBeGreaterThanOrEqual(previousRight - 1e-9);
          }
          if (slot < SLOT_COUNT - 1) {
            const nextLeft = geometry.centres[slot + 1]!.x - CARD_WIDTH / 2;
            expect(rightEdge).toBeLessThanOrEqual(nextLeft + 1e-9);
          }
        }
      }
    }
  });

  it('keeps a fully spread, fully tilted end-slot fan inside the band margin', () => {
    const spreads = stackFanSpreads(5, { budget });
    const outerAngle = spreads[0]!.angle;
    expect(Math.abs(outerAngle)).toBeCloseTo(MAX_ANGLE, 9);
    const halfWidth = tiltedHalfWidth(outerAngle);
    // The shared helper and the test maths agree, so the budget is derived from
    // the same rotated footprint the renderer paints.
    expect(halfWidth).toBeCloseTo(tiltedCardHalfWidth(outerAngle), 9);

    const boundsLeft = band.bounds.x ?? 0;
    const endSlotLeftmost = geometry.centres[0]!.x - budget - halfWidth;
    expect(endSlotLeftmost - boundsLeft).toBeGreaterThanOrEqual(
      RISING_STACK_FAN_BAND_MARGIN_PX - 1e-6,
    );
    // No member of the end-slot fan reaches past the band edge.
    for (const { offset, angle } of spreads) {
      expect(geometry.centres[0]!.x + offset - tiltedHalfWidth(angle)).toBeGreaterThan(boundsLeft);
    }
  });

  it('is deterministic: the same depth and budget always yield the same fan', () => {
    const a = stackFanSpreads(5, { budget });
    const b = stackFanSpreads(5, { budget });
    expect(a).toEqual(b);
  });
});

// ── Hover raise geometry (RISE-0MW11SN8O005WV49, AC1/AC2/AC6) ──
//
// Hovering the visible region of a covered board-stack member raises it: the
// member comes to the front and steps out along its own fan axis, away from the
// pile, by an exported lift distance. These pure tests pin the contract the
// renderer applies — the raise direction and magnitude per fan index, that the
// top member never lifts, that the rest transform is exactly the fan spread,
// and the raised depth's place in the indicator band.

describe('stackMemberRaise (hover raise geometry)', () => {
  const band = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT).board;
  const budget = boardSlotFanBudget(band, SLOT_COUNT);

  /**
   * The card-local point a player's pointer sits on when they hover a covered
   * member's exposed sliver: a few pixels in from the resting face's left edge.
   *
   * The exposed sliver is always on the left of the shipped centred fan —
   * members paint left → right, so the stack-mate painted above every covered
   * member is to its right — which is exactly the point the raise must stay
   * under (AC2/AC5).
   */
  const SLIVER_TRIGGER_LOCAL = { x: -CARD_WIDTH / 2 + 4, y: 0 };

  /**
   * Where a resting trigger point lands in the raised face's local frame.
   *
   * The raise keeps the member's tilt and translates it horizontally, so the
   * trigger's position inside the raised face is the resting local point minus
   * the world step rotated back through the member's tilt (the renderer's own
   * `cardFaceContains` inverse-transform rule). A local point inside
   * `[-w/2, w/2] × [-h/2, h/2]` is on the raised face.
   */
  function triggerInRaisedLocal(
    rest: { offset: number; angle: number },
    raised: { offset: number; angle: number },
  ): { x: number; y: number } {
    const delta = raised.offset - rest.offset;
    return {
      x: SLIVER_TRIGGER_LOCAL.x - delta * Math.cos(rest.angle),
      y: SLIVER_TRIGGER_LOCAL.y + delta * Math.sin(rest.angle),
    };
  }

  it('steps a covered member towards its uncovered side, never along its own offset', () => {
    for (const depth of [2, 3, 4, 5]) {
      const spreads = stackFanSpreads(depth, { budget });
      for (let index = 0; index < depth - 1; index += 1) {
        const rest = spreads[index]!;
        const raise = stackMemberRaise(spreads, index);
        expect(raise.covered).toBe(true);
        expect(raise.rest).toEqual(rest);
        // The raised member keeps its own tilt.
        expect(raise.raised.angle).toBe(rest.angle);
        if (rest.offset === 0) {
          // The fan's middle member is fully exposed by the forward z-order
          // raise alone (its exposed sliver is left but stepping it would only
          // collide with a stack-mate), so it keeps its offset.
          expect(raise.raised.offset).toBe(rest.offset);
          continue;
        }
        // Every covered member's stack-mate is painted to its right, so the
        // exposed sliver is on its left and the step is always leftwards —
        // including members right of the fan centre, whose old `sign(offset)`
        // step pushed the face out from under the pointer.
        expect(raise.raised.offset).toBeCloseTo(
          rest.offset - RISING_CARD_RAISE_LIFT_PX,
          9,
        );
        expect(raise.raised.offset).toBeLessThan(rest.offset);
      }
    }
  });

  it('keeps the trigger point on the raised face at every depth and member', () => {
    for (const depth of [2, 3, 4, 5]) {
      const spreads = stackFanSpreads(depth, { budget });
      for (let index = 0; index < depth - 1; index += 1) {
        const raise = stackMemberRaise(spreads, index);
        const local = triggerInRaisedLocal(raise.rest, raise.raised);
        expect(Math.abs(local.x)).toBeLessThanOrEqual(CARD_WIDTH / 2);
        expect(Math.abs(local.y)).toBeLessThanOrEqual(CARD_HEIGHT / 2);
      }
    }
  });

  it('never lifts the top member (it is never covered) or a one-card slot', () => {
    for (const depth of [1, 2, 3, 4, 5]) {
      const spreads = stackFanSpreads(depth, { budget });
      const top = stackMemberRaise(spreads, depth - 1);
      expect(top.covered).toBe(false);
      expect(top.raised).toEqual(top.rest);
    }
    expect(stackMemberRaise([], 0)).toEqual({
      rest: { offset: 0, angle: 0 },
      raised: { offset: 0, angle: 0 },
      covered: false,
    });
  });

  it('restores exactly the fan spread for the member index', () => {
    const spreads = stackFanSpreads(5, { budget });
    for (let index = 0; index < spreads.length; index += 1) {
      expect(stackMemberRaise(spreads, index).rest).toBe(spreads[index]);
    }
  });

  it('honours an explicit lift distance', () => {
    const spreads = stackFanSpreads(3, { budget });
    const left = stackMemberRaise(spreads, 0, 10);
    expect(left.raised.offset).toBe(left.rest.offset - 10);
  });

  it('places the raised depth above the indicator band and below the face-off panel', () => {
    expect(RISING_CARD_RAISE_DEPTH).toBeGreaterThan(RISING_SLOT_TARGET_GLOW_DEPTH);
    expect(RISING_CARD_RAISE_DEPTH).toBeGreaterThan(RISING_SLOT_TARGET_CHEVRON_DEPTH);
    expect(RISING_CARD_RAISE_DEPTH).toBeLessThan(RISING_FACE_OFF_DEPTH);
  });
});


// ── Legal-target chevron anchor (RISE-0MVWNZ21U003TK8S, AC2/AC4) ──
//
// The chevron is anchored above the card faces, derived from the resolved
// board band and the card face height — never an absolute pixel position. These
// pure tests pin the anchor's contract: it tracks the top card's upper edge,
// stays inside the band when there is no headroom above it, and is
// depth-independent (a stack's top member sits on the slot centre upright).

/** A band with a centre, optional explicit bounds width/height and a max width. */
function chevronBand(opts: {
  centerY?: number;
  top?: number;
  width?: number;
  height?: number;
  maxWidth?: number;
}) {
  const centerY = opts.centerY ?? 360;
  return {
    center: { x: 640, y: centerY },
    left: { x: 0, y: centerY },
    right: { x: 1280, y: centerY },
    bounds: {
      x: 300,
      y: opts.top ?? 0,
      ...(opts.width === undefined ? {} : { width: opts.width }),
      ...(opts.height === undefined ? {} : { height: opts.height }),
    },
    maxWidth: opts.maxWidth ?? 680,
  };
}

describe('TheRisingLayoutAdapter — legal-target chevron anchor (RISE-0MVWNZ21U003TK8S)', () => {
  it('anchors to the top card upper edge when the band leaves headroom above it', () => {
    // Band centre at 360, a card 163 px tall → its upper edge is at 197.
    const band = chevronBand({ centerY: 360, top: 0, height: 720 });
    expect(targetChevronY(band, CARD_FACE_HEIGHT)).toBeCloseTo(
      360 - CARD_FACE_HEIGHT,
      5,
    );
  });

  it('is depth-independent: a deep stack anchors the same as a single card', () => {
    const band = chevronBand({ centerY: 360, top: 0, height: 720 });
    // The top member of a stack sits on the slot centre upright, so the
    // tallest visible card edge is identical regardless of depth.
    const single = targetChevronY(band, CARD_FACE_HEIGHT, 18);
    const deep = targetChevronY(band, CARD_FACE_HEIGHT, 18);
    expect(deep).toBeCloseTo(single, 5);
  });

  it('clamps inside the band top when the card edge would escape it', () => {
    // A tight band: centre 100, a 163 px card would put the edge at -63, which
    // is above the band top (0), so the anchor is pushed down to stay inside.
    const band = chevronBand({ centerY: 100, top: 0, height: 300 });
    const markHeight = 18;
    const y = targetChevronY(band, CARD_FACE_HEIGHT, markHeight);
    expect(y).toBeGreaterThanOrEqual(markHeight / 2);
    expect(y).toBeLessThan(100); // still above the slot centre
  });

  it('keeps the mark inside the band bottom', () => {
    const band = chevronBand({ centerY: 300, top: 0, height: 120 });
    const markHeight = 18;
    const y = targetChevronY(band, CARD_FACE_HEIGHT, markHeight);
    expect(y + markHeight / 2).toBeLessThanOrEqual(120 + 1e-9);
  });

  it('accepts a band with no explicit width or height', () => {
    // width/height are optional in the SDE schema; without them the band top is
    // 0 and the bottom clamp is skipped, but the anchor stays finite and in-band
    // at the top edge.
    const band = chevronBand({ centerY: 360 });
    const markHeight = 18;
    const y = targetChevronY(band, CARD_FACE_HEIGHT, markHeight);
    expect(Number.isFinite(y)).toBe(true);
    expect(y).toBeGreaterThanOrEqual(markHeight / 2);
    expect(y).toBeLessThanOrEqual(360);
  });

  it('respects a wide and a narrow band identically (the anchor is vertical)', () => {
    const wide = chevronBand({ centerY: 360, top: 0, height: 720, width: 900, maxWidth: 900 });
    const narrow = chevronBand({ centerY: 360, top: 0, height: 720, width: 320, maxWidth: 320 });
    expect(targetChevronY(narrow, CARD_FACE_HEIGHT)).toBeCloseTo(
      targetChevronY(wide, CARD_FACE_HEIGHT),
      5,
    );
  });
});

describe('TheRisingLayoutAdapter — pre-face-off staging fan budget (RISE-0MXU9ZQ8Q004QFNP)', () => {
  const band = createTheRisingLayout(THE_RISING_LAYOUT, VIEWPORT).board;
  const SLOT_COUNT = 5;
  const centres = boardRowGeometry(band, SLOT_COUNT).centres;
  const MAX_ANGLE = (RISING_STACK_TILT_MAX_DEGREES * Math.PI) / 180;

  it('bounds the fan by the viewport edge for every contested slot', () => {
    for (const centre of centres) {
      const budget = supportPreviewFanBudget(centre.x, VIEWPORT.width);
      expect(budget).toBeGreaterThan(0);
      // The outermost tilted card stays the margin inside the viewport on the
      // side nearest the edge.
      expect(centre.x - budget - tiltedCardHalfWidth(MAX_ANGLE)).toBeGreaterThanOrEqual(
        RISING_STACK_FAN_BAND_MARGIN_PX - 1e-6,
      );
      expect(centre.x + budget + tiltedCardHalfWidth(MAX_ANGLE)).toBeLessThanOrEqual(
        VIEWPORT.width - RISING_STACK_FAN_BAND_MARGIN_PX + 1e-6,
      );
    }
  });

  it('lets a four-card staging fan reach the preferred stack-fan step', () => {
    const stepTarget = RISING_STACK_BADGE_STEP_PX * RISING_STACK_FAN_STEP_SCALE;
    for (const centre of centres) {
      const budget = supportPreviewFanBudget(centre.x, VIEWPORT.width);
      const spreads = stackFanSpreads(4, { budget });
      // Every adjacent pair is the fan's preferred doubled badge step, so each
      // card keeps a visible sliver with its top-left strength badge.
      for (let index = 1; index < spreads.length; index += 1) {
        expect(spreads[index]!.offset - spreads[index - 1]!.offset).toBeCloseTo(
          stepTarget,
          5,
        );
      }
      expect(Math.abs(spreads[0]!.angle)).toBeCloseTo(MAX_ANGLE, 5);
      expect(Math.abs(spreads[3]!.angle)).toBeCloseTo(MAX_ANGLE, 5);
    }
  });

  it('compresses a deep staging fan onto the budget rather than overrunning the viewport', () => {
    for (const centre of centres) {
      const budget = supportPreviewFanBudget(centre.x, VIEWPORT.width);
      const spreads = stackFanSpreads(12, { budget });
      expect(Math.abs(spreads[0]!.offset)).toBeLessThanOrEqual(budget + 1e-6);
      expect(Math.abs(spreads[spreads.length - 1]!.offset)).toBeLessThanOrEqual(
        budget + 1e-6,
      );
    }
  });

  it('shrinks the budget with the viewport and honours an explicit margin', () => {
    const centre = centres[2]!;
    expect(supportPreviewFanBudget(centre.x, 1024)).toBeLessThan(
      supportPreviewFanBudget(centre.x, VIEWPORT.width),
    );
    expect(supportPreviewFanBudget(centre.x, VIEWPORT.width, undefined, 20)).toBeLessThan(
      supportPreviewFanBudget(centre.x, VIEWPORT.width),
    );
  });
});
