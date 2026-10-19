/**
 * TheRisingRenderer -- renders the The Rising board under the confirmed core
 * loop (RISE-0MV75X0CS0059QL1).
 *
 * The scene paints:
 *
 *   - the HUD — the Rising clock and both victory-point totals (the retired
 *     Memory/Insight economy is gone, AC4);
 *   - the **shared 5-slot board** — each slot holds at most one player card and
 *     one adversary card, rendered offset above/below the slot centre;
 *   - the player's draw deck as a pile and the player's hand through the shared
 *     `HandView`;
 *   - the adversary's hand through a second `HandView` (the confirmed loop has
 *     no per-side timeline).
 *
 * Positioning comes entirely from {@link TheRisingLayout} (resolved from the
 * SLL document) — no hard-coded pixel positions. The old timeline/market
 * bands, the Clouded pile and the conversation overlay are retired (AC4).
 *
 * @module src/scenes/TheRisingRenderer
 */

import Phaser from 'phaser';
import { FONT_FAMILY, HandView, PileView } from '@ui';
import type { Card } from '@card-system/Card';
import { ADVERSARIES, ROSTER, type Adversary, type Spirit } from '../TheRisingContent';
import type { RisingState } from '../TheRisingState';
import { BOARD_SLOT_COUNT, HAND_CAP } from '../TheRisingState';
import type { BoardSide, SlotFaceOff } from '../TheRisingRules';
import {
  boardSlotCentres,
  type TheRisingLayout,
} from './TheRisingLayoutAdapter';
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

/** Depth of the per-slot face-off indication overlay (above the board cards). */
export const RISING_FACE_OFF_DEPTH = 20;

/** Winner highlight colour for a face-off indication (a warm gold). */
export const RISING_FACE_OFF_WINNER_COLOR = 0xf5c542;

/** Divider colour for a face-off indication (the parchment slot stroke). */
export const RISING_FACE_OFF_DIVIDER_COLOR = 0xb9a97f;

/** Backdrop colour of a face-off indication panel. */
export const RISING_FACE_OFF_BACKDROP_COLOR = 0x0e1320;

/** Width of a rendered spirit card, in logical pixels. */
export const RISING_CARD_W = 96;

/** Height of a rendered spirit card, in logical pixels. */
export const RISING_CARD_H = 130;

/** Horizontal gap between spirit cards in a row, in logical pixels. */
export const RISING_CARD_GAP = 10;

/** Vertical offset of a card from its board slot centre. */
export const RISING_BOARD_CARD_OFFSET = RISING_CARD_H * 0.55;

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
 * Per-slot face-off feedback painted on a surviving (winning) board card after
 * an end-of-board resolution (AC3).
 */
export interface BoardFaceOffMarker {
  /** Whether this side won its slot's battle. */
  readonly won: boolean;
  /** The victory points this side gained from the slot. */
  readonly gainedVp: number;
  /** The board slot the battle took place at. */
  readonly slotIndex: number;
}

/**
 * A `CardPile`-shaped model over a deck of spirit ids, so the core `PileView`
 * can render the draw deck without bespoke sprite handling.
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

/** A rendered card on the shared board. */
interface BoardCardSprite {
  readonly side: BoardSide;
  readonly slotIndex: number;
  readonly cardId: string;
  readonly sprite: Phaser.GameObjects.Container;
}

/**
 * The painted objects of one unopposed auto-win indication (grace turn,
 * RISE-0MVCQUDRE005G9B6 AC6).
 *
 * A slot that auto-wins paints a compact `AUTO WIN` badge with its `+N VP`
 * award on the winning side. Reuses the face-off panel constants and depth,
 * and lives in the same indications map so it clears with
 * {@link clearFaceOffIndications} once the previewed end-of-round settles
 * (AC6: "the previewed end-of-round shows the auto-wins").
 */
export interface AutoWinIndicationView {
  /** The board slot that auto-won. */
  readonly slotIndex: number;
  /** The winning side (the only side that held a card at the slot). */
  readonly side: BoardSide;
  /** The container holding the whole indication (named `auto-win-indicator-<slot>`). */
  readonly container: Phaser.GameObjects.Container;
  /** The `AUTO WIN` label (`auto-win-label-<slot>`). */
  readonly label: Phaser.GameObjects.Text;
  /** The `+N VP` award badge (`auto-win-vp-badge-<slot>`). */
  readonly vpBadge: Phaser.GameObjects.Text;
}

/**
 * The display objects of one painted per-slot face-off indication (AC1).
 *
 * Every part is named so tests can locate it via `getByName` (AC3).
 */
export interface FaceOffIndicationView {
  /** The board slot this battle took place at. */
  readonly slotIndex: number;
  /** The container holding the whole indication (named `face-off-indicator-<slot>`). */
  readonly container: Phaser.GameObjects.Container;
  /** The player's total strength text (`face-off-player-strength-<slot>`). */
  readonly playerStrength: Phaser.GameObjects.Text;
  /** The adversary's total strength text (`face-off-adversary-strength-<slot>`). */
  readonly adversaryStrength: Phaser.GameObjects.Text;
  /** The contest divider (`face-off-divider-<slot>`). */
  readonly divider: Phaser.GameObjects.Rectangle;
  /** The highlight behind the winning side's strength (`face-off-winner-highlight-<slot>`). */
  readonly winnerHighlight: Phaser.GameObjects.Rectangle;
  /** The `+N VP` badge on the winning side (`face-off-vp-badge-<slot>`). */
  readonly vpBadge: Phaser.GameObjects.Text;
}

/**
 * Renders the The Rising board and HUD.
 *
 * The renderer is a thin, state-driven view: call {@link setState} then
 * {@link refreshAll} to repaint. It owns the display objects and destroys them
 * in {@link destroy}.
 */
export class TheRisingRenderer {
  /** The player's spirit draw deck (pile of remaining cards). */
  public readonly drawDeckPile: PileView;
  /** Cards held in the player's hand (starting hand plus draws). */
  public readonly handView: HandView;
  /** Cards held in the adversary's hand (cap {@link HAND_CAP}). */
  public readonly adversaryHandView: HandView;

  /** HUD: the player's victory-point total. */
  public readonly playerVpText: Phaser.GameObjects.Text;
  /** HUD: the Rising clock year. */
  public readonly clockText: Phaser.GameObjects.Text;
  /** HUD: the adversary's victory-point total. */
  public readonly adversaryVpText: Phaser.GameObjects.Text;

  /** Section labels for each band. */
  public readonly drawLabel: Phaser.GameObjects.Text;
  public readonly adversaryHandLabel: Phaser.GameObjects.Text;
  public readonly boardLabel: Phaser.GameObjects.Text;
  public readonly handLabel: Phaser.GameObjects.Text;

  private readonly scene: Phaser.Scene;
  private readonly layout: TheRisingLayout;
  private readonly rosterById: ReadonlyMap<string, Spirit>;
  private readonly adversaryById: ReadonlyMap<string, Adversary>;
  private readonly drawDeckModel = new SpiritPileModel();
  /**
   * Visible board-slot placeholders, in slot-index order.
   *
   * One card-sized outlined rectangle per shared-board slot, painted behind the
   * two cards of each slot to advertise the free-placement targets.
   */
  private boardSlotRects: Phaser.GameObjects.Rectangle[] = [];
  /**
   * On-screen centres of the shared board slots, derived once from the layout.
   *
   * The board band's `left`/`right` anchors mark the row envelope; see
   * {@link boardSlotCentres} for the spacing contract.
   */
  private readonly boardSlotPositions: readonly { x: number; y: number }[];
  /** Every rendered board card, per side/slot. */
  private boardSprites: BoardCardSprite[] = [];
  /** Painted per-slot resolution indications, keyed by board slot (AC1). */
  private faceOffIndications = new Map<number, FaceOffIndicationView | AutoWinIndicationView>();
  private state: RisingState;

  constructor(scene: Phaser.Scene, state: RisingState, layout: TheRisingLayout) {
    this.scene = scene;
    this.state = state;
    this.layout = layout;
    this.boardSlotPositions = boardSlotCentres(layout.board, BOARD_SLOT_COUNT);
    this.rosterById = new Map(ROSTER.spirits.map((spirit) => [spirit.id, spirit]));
    this.adversaryById = new Map(ADVERSARIES.map((adversary) => [adversary.id, adversary]));

    this.drawLabel = this.createBandLabel(layout.drawDeck.label, 'Draw Deck');
    this.adversaryHandLabel = this.createBandLabel(layout.adversaryHand.label, 'Adversary Hand');
    this.boardLabel = this.createBandLabel(layout.board.label, 'Shared Board');
    this.handLabel = this.createBandLabel(layout.hand.label, 'Your Hand');

    this.playerVpText = this.createHudText(layout.hud.playerVp, 'rising-player-vp');
    this.clockText = this.createHudText(layout.hud.clock, 'rising-clock', 0.5);
    this.adversaryVpText = this.createHudText(layout.hud.adversaryVp, 'rising-adversary-vp');

    // The pile paints the shared card back (`card_back`), which the scene
    // registers during `preload()` via the core `preloadCardAssets` helper (with
    // the core fallback covering asset-less/headless runs). Keep this key in
    // step with that shared helper — a bespoke texture here would drift from
    // the shared card design.
    this.drawDeckPile = new PileView(scene, {
      x: layout.drawDeck.center.x,
      y: layout.drawDeck.center.y,
      label: 'Draw Deck',
      countColor: '#b9a97f',
      cardTextureFn: () => 'card_back',
    });
    this.drawDeckPile.setPile(this.drawDeckModel);

    this.handView = this.createRow(layout.hand, (card) =>
      this.renderSpiritFace('hand', card as unknown as Spirit),
    );
    this.adversaryHandView = this.createRow(layout.adversaryHand, (card) =>
      this.renderAdversaryFace(card as unknown as Adversary),
    );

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
   * Return the rendered display object for a spirit card in the hand, or on the
   * shared board, or `undefined` when the spirit is not currently rendered there.
   */
  findSpiritSprite(
    zone: 'hand' | 'board',
    spiritId: string,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    if (zone === 'hand') {
      const name = `hand-spirit-${spiritId}`;
      return (
        this.handView.getSprites() as Array<
          Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform
        >
      ).find((sprite) => sprite.name === name);
    }
    const entry = this.boardSprites.find(
      (candidate) => candidate.cardId === spiritId && candidate.side === 'player',
    );
    return entry?.sprite;
  }

  /**
   * Return the rendered card at a shared-board slot for one side, or `undefined`
   * when the slot is empty on that side (the confirmed-loop contract).
   */
  findBoardCard(
    side: BoardSide,
    slotIndex: number,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    const entry = this.boardSprites.find(
      (candidate) => candidate.side === side && candidate.slotIndex === slotIndex,
    );
    return entry?.sprite;
  }

  /**
   * The centres of the five shared board slots, in slot order.
   *
   * Exposed for tests and as the drop-target anchors for the turn controller's
   * drag wiring.
   */
  boardSlots(): readonly { x: number; y: number }[] {
    return this.boardSlotPositions;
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
    band: TheRisingLayout['hand'],
    renderCard: (card: Card) => Phaser.GameObjects.Container,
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
      renderCard,
    });
  }

  /**
   * Paint a spirit card face as a self-contained container.
   *
   * The container is positioned by `HandView` (hand) or by the board slot
   * placement (board); its children are laid out relative to the card centre so
   * no absolute screen positions are used. A strength band is shown so the
   * player can judge face-offs.
   */
  private renderSpiritFace(
    zone: 'hand' | 'board',
    spirit: Spirit,
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(`${zone === 'hand' ? 'hand' : 'board'}-spirit-${spirit.id}`);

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
   * apart from their own spirits at a glance.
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
    this.adversaryHandView.setCards(
      this.toCards(this.resolveAdversaries(this.state.adversaryHand)),
    );
    this.rebuildBoard();
    this.refreshHud();
  }

  /**
   * Repaint only the HUD counters (both victory-point totals and the clock)
   * without rebuilding the card rows.
   */
  refreshHud(): void {
    this.playerVpText.setText(`Player VP ${this.state.playerVp}`);
    this.clockText.setText(`Rising Clock ${this.state.clock}`);
    this.adversaryVpText.setText(`Adversary VP ${this.state.adversaryVp}`);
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

  // ── Shared board (confirmed loop) ────────────────────────

  /**
   * The on-screen centre of board slot `slot` (between the two stacked cards).
   *
   * Falls back to the last computed position for out-of-range indices so the
   * legacy `BOARD_SLOT_COUNT === 1` edge case still resolves sensibly.
   */
  private boardSlotPosition(slot: number): { x: number; y: number } {
    return (
      this.boardSlotPositions[slot] ??
      this.boardSlotPositions[this.boardSlotPositions.length - 1] ??
      { x: this.layout.board.center.x, y: this.layout.board.center.y }
    );
  }

  /**
   * (Re)build the shared board: the five slot placeholders and both sides'
   * cards, from `state.board` per-slot occupancy.
   */
  private rebuildBoard(): void {
    this.clearBoard();
    this.rebuildBoardSlotRects();

    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const centre = this.boardSlotPosition(slot);
      const boardSlot = this.state.board[slot] ?? null;

      const playerPlacement = boardSlot?.player ?? null;
      if (playerPlacement) {
        const spirit = this.rosterById.get(playerPlacement.spiritId);
        if (spirit) {
          const sprite = this.renderSpiritFace('board', spirit);
          sprite.setPosition(centre.x, centre.y + RISING_BOARD_CARD_OFFSET);
          sprite.setData('boardSide', 'player');
          sprite.setData('boardSlot', slot);
          sprite.setData('cardId', spirit.id);
          this.scene.add.existing(sprite);
          this.boardSprites.push({
            side: 'player',
            slotIndex: slot,
            cardId: spirit.id,
            sprite,
          });
        }
      }

      const adversaryPlacement = boardSlot?.adversary ?? null;
      if (adversaryPlacement) {
        const adversary = this.adversaryById.get(adversaryPlacement.adversaryId);
        if (adversary) {
          const sprite = this.renderAdversaryFace(adversary);
          sprite.setPosition(centre.x, centre.y - RISING_BOARD_CARD_OFFSET);
          sprite.setData('boardSide', 'adversary');
          sprite.setData('boardSlot', slot);
          sprite.setData('cardId', adversary.id);
          this.scene.add.existing(sprite);
          this.boardSprites.push({
            side: 'adversary',
            slotIndex: slot,
            cardId: adversary.id,
            sprite,
          });
        }
      }
    }
  }

  /**
   * Rebuild the visible board-slot placeholders (one per shared slot).
   *
   * The placeholders sit behind the two cards of each slot and are never made
   * interactive, so they cannot swallow input intended for a card or a drop.
   */
  rebuildBoardSlotRects(): void {
    this.clearBoardSlotRects();
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const position = this.boardSlotPosition(slot);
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
      rect.setName(`board-slot-${slot}`);
      rect.setData('slotIndex', slot);
      rect.setData('validDrop', false);
      this.boardSlotRects.push(rect);
    }
  }

  /** The visible board-slot placeholders, in slot-index order. */
  getBoardSlotRects(): readonly Phaser.GameObjects.Rectangle[] {
    return [...this.boardSlotRects];
  }

  /**
   * Highlight the board slots that can legally accept the card being dragged
   * and clear every other highlight.
   */
  setBoardSlotHighlights(validSlots: readonly number[]): void {
    const valid = new Set(validSlots);
    this.boardSlotRects.forEach((rect, index) => {
      this.applySlotHighlight(rect, valid.has(index));
    });
  }

  /** Clear every board-slot highlight. */
  clearBoardSlotHighlights(): void {
    this.setBoardSlotHighlights([]);
  }

  /**
   * Paint the per-slot face-off marker on a surviving (winning) board card.
   *
   * Called after an end-of-board resolution repaints the board; the marker is
   * readable from the card sprite via `getData('faceOff')` (AC3).
   */
  setBoardFaceOffMarker(side: BoardSide, slotIndex: number, marker: BoardFaceOffMarker): void {
    const sprite = this.findBoardCard(side, slotIndex);
    if (!sprite) return;
    (sprite as Phaser.GameObjects.GameObject).setData?.('faceOff', marker);
  }

  /**
   * Paint a visible per-slot face-off indication (AC1).
   *
   * For one resolved slot this paints both sides' **total strength** (base +
   * chronological bonus), a divider marking the contest, a highlight behind
   * the winning side's strength and a `+N VP` badge for the award. The
   * layout mirrors the stacked cards: the adversary strength sits above the
   * divider, the player strength below it. The indication is presentation
   * only — it is driven by the pure {@link SlotFaceOff} resolution data and
   * never mutates rules state (AC2).
   *
   * Every display object is named (`face-off-<slot>-<part>`) and the
   * container carries the `faceOff` data marker, so unit and browser tests
   * can inspect the painted comparison via `getByName`/`getData` (AC3). The
   * container is added above the board cards and clears with
   * {@link clearFaceOffIndications} once the presentation settles (AC5).
   *
   * @returns the view of the painted indication, or `undefined` when the
   * slot could not be resolved (no slot centre available).
   */
  showFaceOffIndication(battle: SlotFaceOff): FaceOffIndicationView | undefined {
    const centre = this.boardSlotPosition(battle.slotIndex);
    const winner = battle.winner;
    const gainedVp = winner === 'player' ? battle.playerVp : battle.adversaryVp;
    const slot = battle.slotIndex;

    const container = this.scene.add.container(centre.x, centre.y);
    container.setName(`face-off-indicator-${slot}`);
    container.setDepth(RISING_FACE_OFF_DEPTH);
    container.setData('faceOff', {
      won: true,
      gainedVp,
      slotIndex: slot,
    });

    const backdrop = this.scene.add.rectangle(
      0,
      0,
      RISING_CARD_W,
      92,
      RISING_FACE_OFF_BACKDROP_COLOR,
      0.85,
    );
    backdrop.setName(`face-off-backdrop-${slot}`);
    container.add(backdrop);

    const adversaryStrength = this.scene.add
      .text(0, -26, `${battle.adversaryTotal}`, {
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ff8888',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    adversaryStrength.setName(`face-off-adversary-strength-${slot}`);
    container.add(adversaryStrength);

    const divider = this.scene.add.rectangle(0, 0, 48, 2, RISING_FACE_OFF_DIVIDER_COLOR);
    divider.setName(`face-off-divider-${slot}`);
    container.add(divider);

    const playerStrength = this.scene.add
      .text(0, 26, `${battle.playerTotal}`, {
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#88ff88',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    playerStrength.setName(`face-off-player-strength-${slot}`);
    container.add(playerStrength);

    // Highlight behind the winning side's strength (AC1 winner highlight).
    const winnerHighlight = this.scene.add.rectangle(
      0,
      winner === 'player' ? 26 : -26,
      56,
      24,
      RISING_FACE_OFF_WINNER_COLOR,
      0.35,
    );
    winnerHighlight.setName(`face-off-winner-highlight-${slot}`);
    container.add(winnerHighlight);

    const vpBadge = this.scene.add
      .text(0, winner === 'player' ? 56 : -56, `+${gainedVp} VP`, {
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#f5c542',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    vpBadge.setName(`face-off-vp-badge-${slot}`);
    container.add(vpBadge);

    const view: FaceOffIndicationView = {
      slotIndex: slot,
      container,
      playerStrength,
      adversaryStrength,
      divider,
      winnerHighlight,
      vpBadge,
    };
    this.faceOffIndications.set(slot, view);
    return view;
  }

  /**
   * Paint a compact `AUTO WIN +N VP` badge on an unopposed slot (grace turn,
   * RISE-0MVCQUDRE005G9B6 AC6).
   *
   * A fill-triggered resolution auto-wins each slot the winning side holds
   * alone; this paints that win as a side-coloured `AUTO WIN` label with the
   * winning card's own strength as the `+N VP` badge. The badge is tracked in
   * the same indications map as the face-off panels, so it clears with
   * {@link clearFaceOffIndications} when the previewed end-of-round settles
   * (no lingering sprites). Presentation only — the rules state was settled
   * by the controller before this runs.
   *
   * @returns the painted view, or `undefined` when the slot centre is missing.
   */
  showAutoWinIndication(
    slotIndex: number,
    side: BoardSide,
    gainedVp: number,
  ): AutoWinIndicationView | undefined {
    const centre = this.boardSlotPosition(slotIndex);
    const container = this.scene.add.container(centre.x, centre.y);
    container.setName(`auto-win-indicator-${slotIndex}`);
    container.setDepth(RISING_FACE_OFF_DEPTH);
    container.setData('autoWin', {
      won: true,
      gainedVp,
      slotIndex,
      side,
    });

    const backdrop = this.scene.add.rectangle(
      0,
      0,
      92,
      44,
      RISING_FACE_OFF_BACKDROP_COLOR,
      0.85,
    );
    backdrop.setName(`auto-win-backdrop-${slotIndex}`);
    container.add(backdrop);

    const label = this.scene.add
      .text(0, -10, 'AUTO WIN', {
        fontSize: '12px',
        fontStyle: 'bold',
        color: side === 'player' ? '#88ff88' : '#ff8888',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    label.setName(`auto-win-label-${slotIndex}`);
    container.add(label);

    const vpBadge = this.scene.add
      .text(0, 12, `+${gainedVp} VP`, {
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#f5c542',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    vpBadge.setName(`auto-win-vp-badge-${slotIndex}`);
    container.add(vpBadge);

    const view: AutoWinIndicationView = {
      slotIndex,
      side,
      container,
      label,
      vpBadge,
    };
    this.faceOffIndications.set(slotIndex, view);
    return view;
  }

  /**
   * Remove every painted resolution indication (AC5: no lingering sprites once
   * the resolution presentation settles).
   */
  clearFaceOffIndications(): void {
    for (const view of this.faceOffIndications.values()) {
      view.container.destroy(true);
    }
    this.faceOffIndications.clear();
  }

  /** The painted resolution indications, keyed by board slot. */
  getFaceOffIndications(): ReadonlyMap<number, FaceOffIndicationView | AutoWinIndicationView> {
    return this.faceOffIndications;
  }

  private clearBoard(): void {
    this.clearFaceOffIndications();
    this.clearBoardSlotRects();
    for (const entry of this.boardSprites) {
      entry.sprite.destroy();
    }
    this.boardSprites = [];
  }

  private clearBoardSlotRects(): void {
    for (const rect of this.boardSlotRects) {
      rect.destroy();
    }
    this.boardSlotRects = [];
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
    this.clearBoard();
    this.drawDeckPile.destroy();
    this.handView.destroy();
    this.adversaryHandView.destroy();
    this.playerVpText.destroy();
    this.clockText.destroy();
    this.adversaryVpText.destroy();
    this.drawLabel.destroy();
    this.adversaryHandLabel.destroy();
    this.boardLabel.destroy();
    this.handLabel.destroy();
  }
}
