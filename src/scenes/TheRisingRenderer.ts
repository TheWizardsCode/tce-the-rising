/**
 * TheRisingRenderer -- renders the The Rising board: the Spirit Row market,
 * the adversary row/timeline, the timeline track, the hand, the Clouded
 * recovery pile and the HUD.
 *
 * Positioning comes entirely from {@link TheRisingLayout} (resolved from the
 * SLL document). Card rows are rendered through the core-engine `HandView`
 * component and the recovery pile through `PileView` — there is no bespoke
 * hand/pile rendering or hard-coded pixel positioning here (AC4).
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
import { ADVERSARIES, ROSTER, type Adversary, type Spirit } from '../TheRisingContent';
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
 * A `CardPile`-shaped model over the Clouded spirit ids, so the core
 * `PileView` can render the recovery area without bespoke sprite handling.
 */
class SpiritPileModel {
  private spirits: readonly Spirit[] = [];

  setSpirits(spirits: readonly Spirit[]): void {
    this.spirits = spirits;
  }

  size(): number {
    return this.spirits.length;
  }

  isEmpty(): boolean {
    return this.spirits.length === 0;
  }

  peek(): Spirit | undefined {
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
  /** Spirit Row (market) card row. */
  public readonly marketView: HandView;
  /** Unplaced met spirits (hand) card row. */
  public readonly handView: HandView;
  /** Placed spirits on the timeline, ordered left-to-right. */
  public readonly timelineView: HandView;
  /** Adversaries played to the adversary's own timeline, ordered left-to-right. */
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
  public readonly marketLabel: Phaser.GameObjects.Text;
  public readonly adversaryLabel: Phaser.GameObjects.Text;
  public readonly timelineLabel: Phaser.GameObjects.Text;
  public readonly handLabel: Phaser.GameObjects.Text;

  private readonly scene: Phaser.Scene;
  private readonly layout: TheRisingLayout;
  private readonly rosterById: ReadonlyMap<string, Spirit>;
  private readonly adversaryById: ReadonlyMap<string, Adversary>;
  private readonly cloudedModel = new SpiritPileModel();
  /**
   * Visible insertion-slot placeholders, in insertion-index order.
   *
   * One card-sized outlined rectangle per empty insertion position
   * (`0..timeline.length`), kept in lock-step with `timelineView` by
   * {@link rebuildTimelineSlots}. They sit behind the placed cards and are
   * never made interactive, so they advertise the drop targets without
   * swallowing input.
   */
  private timelineSlotRects: Phaser.GameObjects.Rectangle[] = [];
  /**
   * The active counter-target highlight, or `null` when the adversary card is
   * not highlighted as a valid drop target.
   */
  private adversaryTargetRect: Phaser.GameObjects.Rectangle | null = null;
  private state: RisingState;

  constructor(scene: Phaser.Scene, state: RisingState, layout: TheRisingLayout) {
    this.scene = scene;
    this.state = state;
    this.layout = layout;
    this.rosterById = new Map(ROSTER.spirits.map((spirit) => [spirit.id, spirit]));
    this.adversaryById = new Map(ADVERSARIES.map((adversary) => [adversary.id, adversary]));

    this.marketLabel = this.createBandLabel(layout.spiritRow.label, 'Spirit Row');
    this.adversaryLabel = this.createBandLabel(layout.adversaryRow.label, 'Adversary');
    this.timelineLabel = this.createBandLabel(layout.timeline.label, 'Timeline');
    this.handLabel = this.createBandLabel(layout.hand.label, 'Hand');

    this.memoryText = this.createHudText(layout.hud.memory, 'rising-memory');
    this.playerVpText = this.createHudText(layout.hud.playerVp, 'rising-player-vp');
    this.clockText = this.createHudText(layout.hud.clock, 'rising-clock', 0.5);
    this.adversaryVpText = this.createHudText(layout.hud.adversaryVp, 'rising-adversary-vp');
    this.insightText = this.createHudText(layout.hud.insight, 'rising-insight');

    this.marketView = this.createRow('market', layout.spiritRow);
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
    zone: 'market' | 'timeline' | 'hand',
    spiritId: string,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    const view = zone === 'market' ? this.marketView : zone === 'hand' ? this.handView : this.timelineView;
    const name = `${zone}-spirit-${spiritId}`;
    return (view.getSprites() as Array<Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform>).find(
      (sprite) => sprite.name === name,
    );
  }

  /**
   * Return the rendered display object for an adversary on the adversary row,
   * or `undefined` when it is not currently rendered there.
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
    zone: 'market' | 'adversary' | 'timeline' | 'hand',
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
   * relative to the card centre so no absolute screen positions are used.
   */
  private renderSpiritFace(
    zone: 'market' | 'timeline' | 'hand',
    spirit: Spirit,
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(`${zone}-spirit-${spirit.id}`);

    // Make the custom-rendered card clickable/draggable. A Container has no
    // texture, so an explicit local hit area is required; its children are
    // centred on (0, 0) so the rectangle spans the card bounds.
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

    const dates = this.scene.add
      .text(0, -halfH + 62, spirit.dateRange.label, {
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

    // A Container has no texture, so an explicit local hit area is required;
    // its children are centred on (0, 0) so the rectangle spans the card.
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
    this.marketView.setCards(this.toCards(this.resolveSpirits(this.state.spiritRow)));
    this.handView.setCards(this.toCards(this.resolveSpirits(this.state.hand)));
    this.adversaryView.setCards(this.toCards(this.resolveAdversaries(this.state.adversaryTimeline)));
    this.timelineView.setCards(
      this.toCards(this.state.timeline.map((entry) => this.rosterById.get(entry.spiritId)).filter(
        (spirit): spirit is Spirit => spirit !== undefined,
      )),
    );
    this.rebuildTimelineSlots();

    this.cloudedModel.setSpirits(this.resolveSpirits(this.state.cloudedSpiritIds));
    this.cloudedPile.update();

    this.refreshHud();
  }

  /**
   * Repaint only the HUD counters (Memory, both victory-point totals, the
   * clock and Insight) from the current state, without rebuilding the card
   * rows.
   *
   * Used when a state change affects only the HUD (e.g. a victory-point award
   * or the end-of-turn clock advance) so an in-flight card animation is not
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

  private resolveAdversaries(ids: readonly string[]): Adversary[] {
    return ids
      .map((id) => this.adversaryById.get(id))
      .filter((adversary): adversary is Adversary => adversary !== undefined);
  }

  // ── Timeline slot placeholders (RISE-0MV2T1G9P004DOYF) ──

  /**
   * The visible insertion-slot placeholders, in insertion-index order.
   *
   * Exposed for tests and for the turn controller's drag highlight state. The
   * array holds one rectangle per insertion position for the current timeline:
   * `timeline.length + 1` slots.
   */
  getTimelineSlots(): readonly Phaser.GameObjects.Rectangle[] {
    return [...this.timelineSlotRects];
  }

  /**
   * Rebuild the visible insertion-slot placeholders from the current timeline.
   *
   * One card-sized outlined rectangle is drawn per insertion position
   * (`0..timeline.length`), each centred on the same position a card would
   * rest in if placed there — `timelineView.getInsertionPosition(i)` — so the
   * placeholder marks exactly where the card will land (AC2). The slots sit
   * behind the placed cards and are never made interactive, so they cannot
   * swallow input intended for a placed card.
   *
   * Called on every full repaint, so the count and positions always re-derive
   * from the new timeline length after a placement, undo or redo (AC3).
   */
  rebuildTimelineSlots(): void {
    this.clearTimelineSlots();
    const count = this.timelineView.getCards().length;
    for (let slot = 0; slot <= count; slot += 1) {
      const position = this.timelineView.getInsertionPosition(slot);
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

  // ── Adversary counter-target highlight ─────────────────

  /**
   * Highlight the active adversary card as a valid counter target while a
   * hand spirit is being dragged, or clear the highlight.
   *
   * The highlight is a card-sized outlined rectangle centred on the active
   * adversary's rendered sprite — so it tracks the row's compression — created
   * fresh on demand and destroyed on clear. It reuses the timeline slot
   * highlight styling and sits behind the card (the stroke is still visible
   * around it). Applied instantly, so reduced motion is respected by
   * construction. An empty/invalid request clears any existing highlight.
   */
  setAdversaryTargetHighlight(highlighted: boolean): void {
    this.clearAdversaryTargetHighlight();
    if (!highlighted) return;
    const activeId = this.state.activeAdversaryId;
    if (!activeId) return;
    const sprite = this.findAdversarySprite(activeId);
    if (!sprite) return;

    const rect = this.scene.add.rectangle(
      sprite.x,
      sprite.y,
      RISING_CARD_W + 8,
      RISING_CARD_H + 8,
      RISING_SLOT_HIGHLIGHT_FILL_COLOR,
      RISING_SLOT_HIGHLIGHT_FILL_ALPHA,
    );
    rect.setStrokeStyle(
      RISING_SLOT_HIGHLIGHT_STROKE_WIDTH,
      RISING_SLOT_HIGHLIGHT_STROKE_COLOR,
      1,
    );
    rect.setDepth(RISING_SLOT_DEPTH);
    rect.setName('adversary-target-highlight');
    rect.setData('validDrop', true);
    this.adversaryTargetRect = rect;
  }

  /** Clear the adversary counter-target highlight (no-op when none is shown). */
  clearAdversaryTargetHighlight(): void {
    if (!this.adversaryTargetRect) return;
    this.adversaryTargetRect.destroy();
    this.adversaryTargetRect = null;
  }

  /**
   * The visible adversary counter-target highlight, or `null` when the active
   * adversary card is not currently highlighted as a valid drop target.
   *
   * Exposed for tests and for the turn controller's drag-highlight state.
   */
  getAdversaryTargetHighlight(): Phaser.GameObjects.Rectangle | null {
    return this.adversaryTargetRect;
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
    this.clearAdversaryTargetHighlight();
    this.marketView.destroy();
    this.handView.destroy();
    this.timelineView.destroy();
    this.adversaryView.destroy();
    this.cloudedPile.destroy();
    this.memoryText.destroy();
    this.playerVpText.destroy();
    this.clockText.destroy();
    this.adversaryVpText.destroy();
    this.insightText.destroy();
    this.marketLabel.destroy();
    this.adversaryLabel.destroy();
    this.timelineLabel.destroy();
    this.handLabel.destroy();
  }
}
