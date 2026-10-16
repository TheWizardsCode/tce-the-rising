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

const VIEWPORT = { width: 1280, height: 720 };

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
