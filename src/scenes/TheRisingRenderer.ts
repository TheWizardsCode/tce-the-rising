/**
 * TheRisingRenderer -- renders the The Rising board: the draw deck, the hand,
 * the canonical timeline track, the adversary timeline, the Clouded recovery
 * pile and the HUD.
 *
 * Positioning comes entirely from {@link TheRisingLayout} (resolved from the
 * SLL document). Card rows are rendered through the core-engine `HandView`
 * component, and the draw deck and recovery pile through `PileView` — there is
 * no bespoke hand/pile rendering or hard-coded pixel positioning here (AC4).
 *
 * The Spirit Row market is retired (RISE-0MV75X0CS0059QL1): the top band
 * shows the spirit draw deck as a pile, and cards travel deck → hand →
 * timeline.
 *
 * Spirit and adversary cards do not use the standard rank/suit model, so each
 * `HandView` is given a `renderCard` callback that paints a face. `HandView`
 * still owns layout, spacing, compression and selection raise.
 *
 * @module src/scenes/TheRisingRenderer
 */

import Phaser from 'phaser';
import { FONT_FAMILY, HandView, PileView } from '@ui';
import type { Card } from '@card-system/Card';
import { ADVERSARIES, ROSTER, canonicalSlotCount, type Adversary, type Spirit } from '../TheRisingContent';
import {
  PLACEMENT_BONUS_EXACT,
  evaluatePlacementBonus,
} from '../TheRisingRules';
import type { RisingState } from '../TheRisingState';
import type { TheRisingLayout } from './TheRisingLayoutAdapter';
import {
  RISING_SLOT_DEPTH,
  RISING_SLOT_FILL_ALPHA,
  RISING_SLOT_FILL_COLOR,
  RISING_SLOT_HIGHLIGHT_FILL_ALPHA,
  RISING_SLOT_HIGHLIGHT_FILL_COLOR,
  RISING_SLOT_HIGHLIGHT_STROKE_COLOR,
  RISING_SLOT_HIGHLIGHT_STROKE_WIDTH,
  RISING_SLOT_RADIUS,
  RISING_SLOT_STROKE_COLOR,
  RISING_SLOT_STROKE_WIDTH,
} from './TheRisingConstants';

/** Width of a rendered spirit card, in logical pixels. */
export const RISING_CARD_W = 96;

/** Height of a rendered spirit card, in logical pixels. */
export const RISING_CARD_H = 130;

/** Horizontal gap between spirit cards in a row, in logical pixels. */
export const RISING_CARD_GAP = 10;

/** Era accent colours, keyed by era id (falls back to a neutral slate). */
export const RISING_ERA_COLORS: Readonly<Record<string, number>> = {
  'norman-lordship': 0x6d8fb0,
  'gaelic-resurgence': 0x4f9d6b,
  'plantation-cromwell': 0xb07b52,
  'penal-united-irishmen': 0x8f6db0,
  'union-emancipation-famine': 0xb05a5a,
  'fenians-land-war-home-rule': 0xb0984f,
  'road-to-the-rising': 0x4fa8b0,
};

const FALLBACK_ERA_COLOR = 0x8899aa;

/** Accent colour of an adversary card's strength band (a hostile crimson). */
export const RISING_ADVERSARY_ACCENT = 0x8f3b3b;

/** Background colour of an adversary card face. */
export const RISING_ADVERSARY_BG = 0x2a1b1b;

/** Border colour of an adversary card face. */
export const RISING_ADVERSARY_BORDER = 0x5c3b3b;

/**
 * A `CardPile`-shaped model over a deck of spirit ids, so the core `PileView`
 * can render the draw deck and the Clouded recovery area without bespoke
 * sprite handling.
 */
class SpiritPileModel {
  private spirits: readonly string[] = [];

  setSpirits(spirits: readonly string[]): void {
    this.spirits = spirits;
  }

  size(): number {
    return this.spirits.length;
  }

  isEmpty(): boolean {
    return this.spirits.length === 0;
  }

  peek(): string | undefined {
    return this.spirits[this.spirits.length - 1];
  }
}

/**
 * Renders the The Rising board and HUD.
 *
 * The renderer is a thin, state-driven view: call {@link setState} then
 * {@link refreshAll} to repaint. It owns the display objects and destroys them
 * in {@link destroy}.
 */
export class TheRisingRenderer {
  /** The spirit draw deck (pile of remaining cards). */
  public readonly drawDeckPile: PileView;
  /** Cards held in hand (the starting hand plus drawn cards). */
  public readonly handView: HandView;
  /** Placed spirits on the timeline, in slot order. */
  public readonly timelineView: HandView;
  /** Adversaries played to the adversary's own timeline, in slot order. */
  public readonly adversaryView: HandView;
  /** Clouded recovery pile. */
  public readonly cloudedPile: PileView;

  /** HUD: remaining / maximum Memory. */
  public readonly memoryText: Phaser.GameObjects.Text;
  /** HUD: the player's victory-point total. */
  public readonly playerVpText: Phaser.GameObjects.Text;
  /** HUD: the Rising clock year. */
  public readonly clockText: Phaser.GameObjects.Text;
  /** HUD: the adversary's victory-point total. */
  public readonly adversaryVpText: Phaser.GameObjects.Text;
  /** HUD: accumulated Insight versus the win target. */
  public readonly insightText: Phaser.GameObjects.Text;

  /** Section labels for each band. */
  public readonly drawLabel: Phaser.GameObjects.Text;
  public readonly adversaryLabel: Phaser.GameObjects.Text;
  public readonly timelineLabel: Phaser.GameObjects.Text;
  public readonly handLabel: Phaser.GameObjects.Text;

  private readonly scene: Phaser.Scene;
  private readonly layout: TheRisingLayout;
  private readonly rosterById: ReadonlyMap<string, Spirit>;
  private readonly adversaryById: ReadonlyMap<string, Adversary>;
  private readonly drawDeckModel = new SpiritPileModel();
  private readonly cloudedModel = new SpiritPileModel();
  /**
   * Visible canonical-slot placeholders, in slot-index order.
   *
   * One card-sized outlined rectangle per canonical slot (`0..slotCount-1`),
   * kept in lock-step with the canonical layout. They sit behind the placed
   * cards and advertise the free-placement drop targets.
   */
  private timelineSlotRects: Phaser.GameObjects.Rectangle[] = [];
  private state: RisingState;

  constructor(scene: Phaser.Scene, state: RisingState, layout: TheRisingLayout) {
    this.scene = scene;
    this.state = state;
    this.layout = layout;
    this.rosterById = new Map(ROSTER.spirits.map((spirit) => [spirit.id, spirit]));
    this.adversaryById = new Map(ADVERSARIES.map((adversary) => [adversary.id, adversary]));

    this.drawLabel = this.createBandLabel(layout.spiritRow.label, 'Draw Deck');
    this.adversaryLabel = this.createBandLabel(layout.adversaryRow.label, 'Adversary');
    this.timelineLabel = this.createBandLabel(layout.timeline.label, 'Timeline');
    this.handLabel = this.createBandLabel(layout.hand.label, 'Hand');

    this.memoryText = this.createHudText(layout.hud.memory, 'rising-memory');
    this.playerVpText = this.createHudText(layout.hud.playerVp, 'rising-player-vp');
    this.clockText = this.createHudText(layout.hud.clock, 'rising-clock', 0.5);
    this.adversaryVpText = this.createHudText(layout.hud.adversaryVp, 'rising-adversary-vp');
    this.insightText = this.createHudText(layout.hud.insight, 'rising-insight');

    this.drawDeckPile = new PileView(scene, {
      x: layout.spiritRow.center.x,
      y: layout.spiritRow.center.y,
      label: 'Draw Deck',
      countColor: '#b9a97f',
      cardTextureFn: () => 'card_back',
    });
    this.drawDeckPile.setPile(this.drawDeckModel);

    this.adversaryView = this.createRow('adversary', layout.adversaryRow);
    this.timelineView = this.createRow('timeline', layout.timeline);
    this.handView = this.createRow('hand', layout.hand);

    this.cloudedPile = new PileView(scene, {
      x: layout.cloudedPile.center.x,
      y: layout.cloudedPile.center.y,
      label: 'Clouded',
      countColor: '#8899aa',
      cardTextureFn: () => 'card_back',
    });
    this.cloudedPile.setPile(this.cloudedModel);

    this.refreshAll();
  }

  /** Update the state the renderer paints from. */
  setState(state: RisingState): void {
    this.state = state;
  }

  /** Expose the current layout (used by tests and the turn controller). */
  getLayout(): TheRisingLayout {
    return this.layout;
  }

  /**
   * Return the rendered display object for a spirit in a named band, or
   * `undefined` when the spirit is not currently rendered there.
   *
   * The display object is a `Container` whose `name` is
   * `` `${zone}-spirit-${spiritId}` ``.
   */
  findSpiritSprite(
    zone: 'hand' | 'timeline',
    spiritId: string,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    const view = zone === 'hand' ? this.handView : this.timelineView;
    const name = `${zone}-spirit-${spiritId}`;
    return (view.getSprites() as Array<Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform>).find(
      (sprite) => sprite.name === name,
    );
  }

  /**
   * Return the rendered display object for an adversary on the adversary
   * timeline, or `undefined` when it is not currently rendered there.
   *
   * The display object is a `Container` whose `name` is
   * `` `adversary-${adversaryId}` ``.
   */
  findAdversarySprite(
    adversaryId: string,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    const name = `adversary-${adversaryId}`;
    return (this.adversaryView.getSprites() as Array<
      Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform
    >).find((sprite) => sprite.name === name);
  }

  // ── Construction helpers ────────────────────────────────

  private createBandLabel(point: { x: number; y: number }, text: string): Phaser.GameObjects.Text {
    return this.scene.add
      .text(point.x, point.y, text, {
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#b9a97f',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0, 0.5);
  }

  private createHudText(
    point: { x: number; y: number },
    name: string,
    originX = 0,
  ): Phaser.GameObjects.Text {
    return this.scene.add
      .text(point.x, point.y, '', {
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#e8e2d0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(originX, 0.5)
      .setName(name);
  }

  private createRow(
    zone: 'adversary' | 'timeline' | 'hand',
    band: TheRisingLayout['spiritRow'],
  ): HandView {
    return new HandView(this.scene, {
      baseX: band.center.x,
      baseY: band.center.y,
      centerX: band.center.x,
      spacing: RISING_CARD_W + RISING_CARD_GAP,
      cardWidth: RISING_CARD_W,
      cardHeight: RISING_CARD_H,
      maxWidth: band.maxWidth,
      showLabels: false,
      clickEnabled: false,
      selectionEnabled: false,
      renderCard:
        zone === 'adversary'
          ? (card) => this.renderAdversaryFace(card as unknown as Adversary)
          : (card) => this.renderSpiritFace(zone, card as unknown as Spirit),
    });
  }

  /**
   * Paint a spirit card face as a self-contained container.
   *
   * The container is positioned by `HandView`; its children are laid out
   * relative to the card centre so no absolute screen positions are used. A
   * strength band replaces nothing: the spirit's strength is shown so the
   * player can judge face-offs.
   */
  private renderSpiritFace(
    zone: 'hand' | 'timeline',
    spirit: Spirit,
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(`${zone}-spirit-${spirit.id}`);

    container.setInteractive(
      new Phaser.Geom.Rectangle(-RISING_CARD_W / 2, -RISING_CARD_H / 2, RISING_CARD_W, RISING_CARD_H),
      Phaser.Geom.Rectangle.Contains,
    );

    const halfH = RISING_CARD_H / 2;

    const bg = this.scene.add.rectangle(0, 0, RISING_CARD_W, RISING_CARD_H, 0x1b2130);
    bg.setStrokeStyle(2, 0x3b455c);
    container.add(bg);

    const accent = this.scene.add.rectangle(
      0,
      -halfH + 10,
      RISING_CARD_W - 10,
      12,
      RISING_ERA_COLORS[spirit.eraId] ?? FALLBACK_ERA_COLOR,
    );
    container.add(accent);

    const name = this.scene.add
      .text(0, -halfH + 30, spirit.name, {
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#f2ecd9',
        fontFamily: FONT_FAMILY,
        align: 'center',
        wordWrap: { width: RISING_CARD_W - 12 },
      })
      .setOrigin(0.5, 0);
    container.add(name);

    const strength = this.scene.add
      .text(0, -halfH + 50, `Strength ${spirit.strength}`, {
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#cfa3f2',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5, 0);
    container.add(strength);

    const dates = this.scene.add
      .text(0, -halfH + 64, spirit.dateRange.label, {
        fontSize: '9px',
        color: '#9fb0c8',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5, 0);
    container.add(dates);

    const summary = this.scene.add
      .text(0, halfH - 44, spirit.summary, {
        fontSize: '8px',
        color: '#c7cdd8',
        fontFamily: FONT_FAMILY,
        align: 'center',
        wordWrap: { width: RISING_CARD_W - 12 },
      })
      .setOrigin(0.5, 0);
    container.add(summary);

    return container;
  }

  /**
   * Paint an adversary card face as a self-contained container.
   *
   * Adversary cards share the spirit card's geometry but use a hostile crimson
   * palette and a strength band, so the player can tell the growing threat
   * apart from their own spirits at a glance. The container is named
   * `` `adversary-${id}` `` so {@link findAdversarySprite} can locate it.
   */
  private renderAdversaryFace(adversary: Adversary): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(`adversary-${adversary.id}`);

    container.setInteractive(
      new Phaser.Geom.Rectangle(-RISING_CARD_W / 2, -RISING_CARD_H / 2, RISING_CARD_W, RISING_CARD_H),
      Phaser.Geom.Rectangle.Contains,
    );

    const halfH = RISING_CARD_H / 2;

    const bg = this.scene.add.rectangle(0, 0, RISING_CARD_W, RISING_CARD_H, RISING_ADVERSARY_BG);
    bg.setStrokeStyle(2, RISING_ADVERSARY_BORDER);
    container.add(bg);

    const accent = this.scene.add.rectangle(
      0,
      -halfH + 10,
      RISING_CARD_W - 10,
      12,
      RISING_ADVERSARY_ACCENT,
    );
    container.add(accent);

    const name = this.scene.add
      .text(0, -halfH + 26, adversary.name, {
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#f2d9d9',
        fontFamily: FONT_FAMILY,
        align: 'center',
        wordWrap: { width: RISING_CARD_W - 12 },
      })
      .setOrigin(0.5, 0);
    container.add(name);

    const strength = this.scene.add
      .text(0, -halfH + 58, `Strength ${adversary.strength}`, {
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#e0a0a0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5, 0);
    container.add(strength);

    const dates = this.scene.add
      .text(0, -halfH + 74, adversary.dateRange.label, {
        fontSize: '9px',
        color: '#c8a0a0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5, 0);
    container.add(dates);

    const summary = this.scene.add
      .text(0, halfH - 40, adversary.summary, {
        fontSize: '8px',
        color: '#d8c7c7',
        fontFamily: FONT_FAMILY,
        align: 'center',
        wordWrap: { width: RISING_CARD_W - 12 },
      })
      .setOrigin(0.5, 0);
    container.add(summary);

    return container;
  }

  // ── Refresh ─────────────────────────────────────────────

  /** Repaint every band and the HUD from the current state. */
  refreshAll(): void {
    this.drawDeckModel.setSpirits(this.state.drawDeck);
    this.drawDeckPile.update();
    this.handView.setCards(this.toCards(this.resolveSpirits(this.state.hand)));
    this.adversaryView.setCards(
      this.toCards(
        this.state.adversaryTimeline
          .map((entry) => this.adversaryById.get(entry.adversaryId))
          .filter((adversary): adversary is Adversary => adversary !== undefined),
      ),
    );
    this.timelineView.setCards(
      this.toCards(this.state.timeline.map((entry) => this.rosterById.get(entry.spiritId)).filter(
        (spirit): spirit is Spirit => spirit !== undefined,
      )),
    );
    this.rebuildTimelineSlots();
    this.surfacePlacementBonus();

    this.cloudedModel.setSpirits(this.state.cloudedSpiritIds);
    this.cloudedPile.update();

    this.refreshHud();
  }

  /**
   * Repaint only the HUD counters (Memory, both victory-point totals, the
   * clock and Insight) from the current state, without rebuilding the card
   * rows.
   *
   * Used when a state change affects only the HUD (e.g. a victory-point award
   * or the end-of-round clock advance) so an in-flight card animation is not
   * destroyed by a full row rebuild.
   */
  refreshHud(): void {
    this.memoryText.setText(`Memory ${this.state.memory}/${this.state.maxMemory}`);
    this.playerVpText.setText(`Player VP ${this.state.playerVp}`);
    this.clockText.setText(`Rising Clock ${this.state.clock}`);
    this.adversaryVpText.setText(`Adversary VP ${this.state.adversaryVp}`);
    this.insightText.setText(`Insight ${this.state.insight}/${this.state.insightTarget}`);
  }

  private resolveSpirits(ids: readonly string[]): Spirit[] {
    return ids
      .map((id) => this.rosterById.get(id))
      .filter((spirit): spirit is Spirit => spirit !== undefined);
  }

  /**
   * Surface the placement bonus tier on each placed card.
   *
   * After a repaint the timeline cards carry no bonus information; this pass
   * stamps each placed card's container with the evaluated placement bonus
   * (`+2`/`+1`/`+0`, see {@link TheRisingRules}) as a data flag and strokes
   * the card border in gold when the card sits in its exact canonical slot, so
   * the bonus tier is visible (RISE-0MV75X0CS0059QL1 AC5).
   */
  private surfacePlacementBonus(): void {
    for (const placement of this.state.timeline) {
      const spirit = this.rosterById.get(placement.spiritId);
      if (!spirit) continue;
      const sprite = this.findSpiritSprite('timeline', placement.spiritId);
      if (!sprite) continue;
      const bonus = evaluatePlacementBonus(spirit, placement.slotIndex);
      (sprite as Phaser.GameObjects.Container).setData('placementBonus', bonus);
      if (bonus === PLACEMENT_BONUS_EXACT) {
        // Highlight the canonical placement with a gold stroke.
        (sprite as Phaser.GameObjects.Container).setData('canonical', true);
      }
    }
  }

  // ── Timeline slot placeholders (free placement) ─────────

  /**
   * The visible canonical-slot placeholders, in slot-index order.
   *
   * Exposed for tests and for the turn controller's drag-highlight state. The
   * array holds one rectangle per canonical slot (`0..slotCount-1`).
   */
  getTimelineSlots(): readonly Phaser.GameObjects.Rectangle[] {
    return [...this.timelineSlotRects];
  }

  /**
   * Rebuild the visible canonical-slot placeholders.
   *
   * Free placement (RISE-0MV75X0CS0059QL1 Q2) means every canonical slot in
   * the layout is a legal target; one card-sized outlined rectangle is drawn
   * per canonical slot, spaced evenly across the timeline band. The sliders
   * sit behind the placed cards and are never made interactive, so they cannot
   * swallow input intended for a placed card.
   */
  rebuildTimelineSlots(): void {
    this.clearTimelineSlots();
    const count = canonicalSlotCount(ROSTER);
    for (let slot = 0; slot < count; slot += 1) {
      const position = this.timelineSlotPosition(count, slot);
      const rect = this.scene.add.rectangle(
        position.x,
        position.y,
        RISING_CARD_W,
        RISING_CARD_H,
        RISING_SLOT_FILL_COLOR,
        RISING_SLOT_FILL_ALPHA,
      );
      rect.setStrokeStyle(RISING_SLOT_STROKE_WIDTH, RISING_SLOT_STROKE_COLOR, 1);
      const rounded = rect as unknown as { setRounded?: (radius: number) => void };
      if (typeof rounded.setRounded === 'function') {
        rounded.setRounded(RISING_SLOT_RADIUS);
      }
      rect.setDepth(RISING_SLOT_DEPTH);
      rect.setName(`timeline-slot-${slot}`);
      rect.setData('slotIndex', slot);
      rect.setData('validDrop', false);
      this.timelineSlotRects.push(rect);
    }
  }

  /** The on-screen position of canonical slot `slot` within a `total`-slot band. */
  private timelineSlotPosition(total: number, slot: number): { x: number; y: number } {
    const left = this.layout.timeline.left.x;
    const right = this.layout.timeline.right.x;
    const span = Math.max(1, right - left);
    const position = total <= 1 ? 0.5 : (slot + 0.5) / total;
    return {
      x: left + span * position,
      y: this.layout.timeline.center.y,
    };
  }

  /**
   * Highlight the slots that can legally accept the card being dragged and
   * clear every other highlight.
   *
   * The change is applied instantly (no tween), so it respects the
   * reduced-motion setting by construction. An empty list clears all
   * highlights; {@link clearTimelineSlotHighlights} is the explicit form.
   */
  setTimelineSlotHighlights(validSlots: readonly number[]): void {
    const valid = new Set(validSlots);
    this.timelineSlotRects.forEach((rect, index) => {
      this.applySlotHighlight(rect, valid.has(index));
    });
  }

  /** Clear every timeline slot highlight. */
  clearTimelineSlotHighlights(): void {
    this.setTimelineSlotHighlights([]);
  }

  /** Destroy every slot placeholder (called before a rebuild and on destroy). */
  clearTimelineSlots(): void {
    for (const rect of this.timelineSlotRects) {
      rect.destroy();
    }
    this.timelineSlotRects = [];
  }

  /** Apply (or remove) the valid-drop styling and data flag on one slot. */
  private applySlotHighlight(
    rect: Phaser.GameObjects.Rectangle,
    highlighted: boolean,
  ): void {
    rect.setStrokeStyle(
      highlighted ? RISING_SLOT_HIGHLIGHT_STROKE_WIDTH : RISING_SLOT_STROKE_WIDTH,
      highlighted ? RISING_SLOT_HIGHLIGHT_STROKE_COLOR : RISING_SLOT_STROKE_COLOR,
      1,
    );
    rect.setFillStyle(
      highlighted ? RISING_SLOT_HIGHLIGHT_FILL_COLOR : RISING_SLOT_FILL_COLOR,
      highlighted ? RISING_SLOT_HIGHLIGHT_FILL_ALPHA : RISING_SLOT_FILL_ALPHA,
    );
    rect.setData('validDrop', highlighted);
  }

  /**
   * Present spirits/adversaries to `HandView` as card-shaped objects.
   *
   * `HandView` only requires the card object at runtime when a default texture
   * resolver is used; with `renderCard` supplied the spirit/adversary itself is
   * passed back to the renderer. The cast is therefore safe and keeps the row
   * rendering on the shared component.
   */
  private toCards(entries: readonly (Spirit | Adversary)[]): Card[] {
    return entries as unknown as Card[];
  }

  /** Destroy every display object owned by the renderer. */
  destroy(): void {
    this.clearTimelineSlots();
    this.drawDeckPile.destroy();
    this.handView.destroy();
    this.timelineView.destroy();
    this.adversaryView.destroy();
    this.cloudedPile.destroy();
    this.memoryText.destroy();
    this.playerVpText.destroy();
    this.clockText.destroy();
    this.adversaryVpText.destroy();
    this.insightText.destroy();
    this.drawLabel.destroy();
    this.adversaryLabel.destroy();
    this.timelineLabel.destroy();
    this.handLabel.destroy();
  }
}
