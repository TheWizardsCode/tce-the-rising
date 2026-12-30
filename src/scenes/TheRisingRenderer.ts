/**
 * TheRisingRenderer -- renders the The Rising board under the confirmed core
 * loop (RISE-0MV75X0CS0059QL1).
 *
 * The scene paints:
 *
 *   - the HUD — both victory-point totals (the retired Memory/Insight
 *     economy and the death-date clock are gone, AC4);
 *   - the **shared 5-slot board** — each slot holds at most one player card and
 *     one adversary card, rendered offset above/below the slot centre;
 *   - the player's draw deck as a pile in the bottom-left corner and the
 *     player's hand through the shared `HandView`;
 *   - the adversary's draw deck as a second pile (orange back) at the left
 *     edge level with its hand;
 *   - each side's **face-up discard pile** to the **right** of its own hand
 *     (RISE-0MVLJDY46000S9I7 AC2, RISE-0MX5UZAX4001TQ8K AC1/AC3), painted
 *     through the shared `PileView` from
 *     `state.playerDiscard` / `state.adversaryDiscard` — the top discarded
 *     card's portrait is shown face-up, never a card back;
 *   - the adversary's hand through a second `HandView` (face-down by default;
 *     the dev-only "Reveal AI Cards" debug tool flips it for inspection);
 *     the confirmed loop has no per-side timeline.
 *
 * Card movement is the animator's job, not the renderer's — but the renderer
 * owns the **face-down presentation** both flights borrow: the card-back
 * overlay helpers ({@link TheRisingRenderer.showSpiritCardBack} for the
 * player's draw and {@link TheRisingRenderer.showAdversaryCardBack} for a card
 * played out of the adversary's face-down hand) and the
 * {@link TheRisingRenderer.showSpiritFace} swap that removes them at the
 * reveal flip's midpoint.
 *
 * Positioning comes entirely from {@link TheRisingLayout} (resolved from the
 * SLL document) — no hard-coded pixel positions. The old timeline/market
 * bands, the four band captions, the Clouded pile and the conversation
 * overlay are retired (AC4): deck counts render as bare numerals.
 *
 * @module src/scenes/TheRisingRenderer
 */

import Phaser from 'phaser';
import {
  FONT_FAMILY,
  HandView,
  PileView,
  attachHudTooltipZone,
  createActionButton,
} from '@ui';
import type { TooltipInputType, TooltipManager } from '@ui';
import type { Card } from '@card-system/Card';
import type { SoundManager } from '@core-engine';
import {
  RISING_ADVERSARY_BACK_KEY,
  RISING_PLAYER_BACK_KEY,
  deckBackKey,
} from './TheRisingDeckAssets';
import { getTurnDraw } from '../TheRisingTurnDraw';
import { ADVERSARIES, ROSTER, type Adversary, type MomentCard, type Spirit, figureNameById, figureSideById, findMomentById, isMomentId } from '../TheRisingContent';
import {
  ERA_BAND_DIVIDER_WIDTH,
  ERA_BAND_SEGMENT_COUNT,
  RISING_ERA_BAND,
  eraBandMarker,
  eraBandPosition,
  type EraCardSide,
} from '../TheRisingEraPalette';
import type { RisingState } from '../TheRisingState';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  stackDepth,
  slotMomentId,
  stackMembers,
  stackRepresentativeDeathYear,
  stackStrength,
  type AdversaryPlacement,
  type SpiritPlacement,
} from '../TheRisingState';
import type { BoardSide, SlotFaceOff } from '../TheRisingRules';
import {
  formatSlotYearSpanLabel,
  slotAdultWindowSpan,
  slotYearSpanLabelSide,
  type SlotYearSpanSide,
} from '../TheRisingSlotYearSpan';
import {
  evaluateMatchOutcome,
  evaluateProgressiveEndCondition,
  slotMomentContributionForFigure,
} from '../TheRisingRules';
import {
  buildBoardStackMenu,
  buildHandCardMenu,
  type ContextMenuPointerPosition,
  type ContextMenuRendererFacts,
  type ContextMenuRequest,
} from '../TheRisingContextMenu';
import {
  boardSlotCellWidth,
  boardSlotFanBudget,
  boardSlotCentres,
  boardRowGeometry,
  type RisingRowGeometry,
  stackFanSpreads,
  stackMemberRaise,
  targetChevronY,
  type TheRisingLayout,
} from './TheRisingLayoutAdapter';
import {
  BADGE_CENTRE,
  BADGE_COLOURS,
  BADGE_DAMAGED_STROKE_COLOUR,
  BADGE_NUMERAL_COLOURS,
  BADGE_NUMERAL_FONT_SIZE,
  BADGE_RADIUS,
  CARD_ACCENT_REGION,
  CARD_ART_REGION,
  CARD_BOARD_STACK_OFFSET_RATIO,
  CARD_DATES_FONT_SIZE,
  CARD_DATES_REGION,
  CARD_DATES_MAX_LINES,
  CARD_NAME_FONT_SIZE,
  CARD_NAME_MAX_LINES,
  CARD_NAME_REGION,
  CARD_MOMENT_TEXT_FONT_SIZE,
  CARD_MOMENT_TEXT_MAX_LINES,
  CARD_MOMENT_TEXT_REGION,
  MOMENT_BUBBLE_FONT_SIZE,
  MOMENT_BUBBLE_RADIUS,
  MOMENT_SIDE_VALUE_FONT_SIZE,
  artFitScale,
  badgeStrengthValue,
  cardBadgeStrength,
  fitScaleWithinRegion,
  formatStackCountLabel,
  formatStrengthLabel,
  momentBadgeLabel,
  momentBubbleCentre,
  momentBubbleLabel,
  momentFaceText,
  momentParticipantArtRegions,
  momentParticipantValueLabel,
  momentSideValueAnchor,
  regionCentre,
  strengthBadgeRepaint,
  toCardRelative,
} from './TheRisingCardFace';
import {
  momentParticipantPortraits,
  portraitTextureKey,
  type PortraitSide,
} from '../TheRisingPortraits';
import { ensureRisingArenaBackdrop } from './TheRisingArenaBackdrop';
import { portraitAttribution } from '../TheRisingAttribution';
import { formatDamageReadout, formatExchangeStrength, formatSupportReadOut } from '../TheRisingDamageReadout';
import {
  adversaryTooltipSource,
  attachedMomentLines,
  cardTooltipContent,
  momentTooltipContent,
  momentTooltipSource,
  spiritTooltipSource,
  stackSummaryLines,
  type CardStackSummary,
  type CardStackSummaryMember,
} from '../TheRisingCardTooltip';
import { CardTooltipDwell, cardTooltipDelayMs } from './TheRisingCardTooltipDwell';
import {
  RISING_CARD_H,
  RISING_CARD_W,
  RISING_ARENA_BACKDROP_DEPTH,
  RISING_ARENA_BACKDROP_KEY,
  RISING_ARENA_CLEAR_FADE_DURATION,
  RISING_ARENA_REVEAL_FADE_DURATION,
  RISING_ARENA_ROW_DEPTH,
  RISING_CARD_RAISE_DEPTH,
  RISING_DISCARD_FLIGHT_DEPTH,
  RISING_DISCARD_MOMENT_DEPTH,
  RISING_FACE_OFF_DEPTH,
  RISING_FACE_OFF_RESULT_DEPTH,
  RISING_HAND_DEPTH,
  RISING_HAND_DEPTH_STEP,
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
  RISING_SLOT_YEAR_SPAN_COLOUR,
  RISING_SLOT_YEAR_SPAN_DEPTH,
  RISING_SLOT_YEAR_SPAN_FONT_SIZE,
  RISING_SLOT_YEAR_SPAN_NAME_PREFIX,
  RISING_SLOT_YEAR_SPAN_SIDE_OFFSET,
  RISING_SLOT_YEAR_SPAN_STROKE_COLOUR,
  RISING_SLOT_YEAR_SPAN_STROKE_WIDTH,
  RISING_SLOT_TARGET_GLOW_DEPTH,
  RISING_SLOT_TARGET_GLOW_FILL_ALPHA,
  RISING_SLOT_TARGET_GLOW_FILL_COLOR,
  RISING_SLOT_TARGET_GLOW_MARGIN,
  RISING_SLOT_TARGET_GLOW_STROKE_COLOR,
  RISING_SLOT_TARGET_GLOW_STROKE_WIDTH,
  RISING_SLOT_TARGET_CHEVRON_DEPTH,
  RISING_SLOT_TARGET_CHEVRON_FILL_ALPHA,
  RISING_SLOT_TARGET_CHEVRON_FILL_COLOR,
  RISING_SLOT_TARGET_CHEVRON_HEIGHT,
  RISING_SLOT_TARGET_CHEVRON_MARGIN,
  RISING_SLOT_TARGET_CHEVRON_STROKE_COLOR,
  RISING_SLOT_TARGET_CHEVRON_STROKE_WIDTH,
  RISING_SLOT_TARGET_CHEVRON_WIDTH,
} from './TheRisingConstants';

/**
 * Depth of the per-slot face-off indication overlay (above the board cards).
 *
 * Defined in {@link ./TheRisingConstants} so the card animations (slash stroke)
 * can share it without importing this renderer; re-exported here for the
 * renderer's public surface.
 */
export { RISING_FACE_OFF_DEPTH };

/** Winner highlight colour for a face-off indication (a warm gold). */
export const RISING_FACE_OFF_WINNER_COLOR = 0xf5c542;

/** Divider colour for a face-off indication (the parchment slot stroke). */
export const RISING_FACE_OFF_DIVIDER_COLOR = 0xb9a97f;

/** Backdrop colour of a face-off indication panel. */
export const RISING_FACE_OFF_BACKDROP_COLOR = 0x0e1320;

/**
 * Width of a rendered spirit card, in logical pixels.
 *
 * Defined in {@link ./TheRisingConstants} so card animations can share the
 * geometry without importing this renderer; re-exported for the renderer's
 * public surface.
 */
export { RISING_CARD_W };

/**
 * Height of a rendered spirit card, in logical pixels.
 *
 * Re-exported from {@link ./TheRisingConstants} (see {@link RISING_CARD_W}).
 */
export { RISING_CARD_H };

/** Horizontal gap between spirit cards in a row, in logical pixels. */
export const RISING_CARD_GAP = 10;

/** Stroke colour of a selected hand card's grouped highlight (a warm gold). */
export const RISING_HAND_SELECTION_COLOUR = 0xf5c542;

/**
 * Alpha of the soft wash painted behind a selected hand card.
 *
 * Low enough that the card face stays readable while the grouped selection is
 * unmistakable, and drawn **behind** the card so it never tints the portrait.
 */
export const RISING_HAND_SELECTION_ALPHA = 0.35;

/**
 * Alpha of the soft wash painted behind a hand card that is **compatible**
 * with the whole current selection (RISE-0MWBXAM3N004S0ZJ AC3).
 *
 * A deliberately fainter sibling of {@link RISING_HAND_SELECTION_ALPHA}: the
 * same gold hue and stroke language, but a lower fill alpha (and a lighter
 * stroke), so a compatible card reads as "can be placed with this selection"
 * without ever being mistaken for selected. The compatibility highlight only
 * ever sits behind **non-selected** cards.
 */
export const RISING_HAND_COMPATIBLE_ALPHA = 0.18;

/**
 * Stroke colour of the retire (timeline) selection affordance
 * (RISE-0MWKLL30H008RCHX).
 *
 * A cool cyan, deliberately distinct from the hand selection's warm gold
 * ({@link RISING_HAND_SELECTION_COLOUR}) and from the green legal-drop
 * highlight (`RISING_SLOT_HIGHLIGHT_STROKE_COLOR`), so a selected timeline
 * stack, a selected hand card and a drop target never read as the same thing.
 */
export const RISING_TIMELINE_SELECTION_COLOUR = 0x7ad7f0;

/**
 * Fill alpha of the retire selection outline. Transparent: the affordance is a
 * **ring** around each selected stack member, never a wash over its face.
 */
export const RISING_TIMELINE_SELECTION_ALPHA = 0;

/** Stroke width of the retire selection ring, in logical pixels. */
export const RISING_TIMELINE_SELECTION_STROKE_WIDTH = 3;

/** Vertical offset of a card from its board slot centre. */
export const RISING_BOARD_CARD_OFFSET = RISING_CARD_H * CARD_BOARD_STACK_OFFSET_RATIO;

/**
 * The whole card **face**, as a rectangle in card-local (centre-relative)
 * coordinates.
 *
 * This is the single trigger region for a card's tooltip
 * (RISE-0MVRM9RQA00247DK): a face shows its tooltip whenever the scene pointer
 * is inside this rectangle, in the card's own coordinate space. Deriving it
 * from {@link RISING_CARD_W}/{@link RISING_CARD_H} means a future card resize
 * keeps the whole-face trigger, and *testing* it geometrically means the
 * region can never shrink to one child (the portrait art, a text band, the
 * strength badge) or be stolen by a later-created interactive object (a
 * board-slot drop zone, the draw/discard zones, a card-back overlay).
 *
 * The face builders still call `Container.setInteractive` with the same
 * rectangle, because the hand gestures (click-to-select, drag-to-board,
 * drag-to-discard) are driven by Phaser's own hit test — the tooltip simply no
 * longer depends on its outcome.
 */
export function risingCardFaceRect(): Phaser.Geom.Rectangle {
  return new Phaser.Geom.Rectangle(
    -RISING_CARD_W / 2,
    -RISING_CARD_H / 2,
    RISING_CARD_W,
    RISING_CARD_H,
  );
}

/**
 * The polygon points of a downward-pointing legal-target chevron, in the
 * `0…width × 0…height` space Phaser's `Polygon` expects.
 *
 * A filled **V** band rather than a solid triangle, so it reads as a chevron
 * pointing at the cell below it. The two arms share the bottom tip; `inset` is
 * the horizontal arm thickness and `arm` the vertical one, both proportional to
 * the mark's own size so a clamped (narrower) chevron keeps its shape.
 *
 * Points use a top-left origin because a Phaser `Polygon` renders its points
 * offset by `origin × size` (default origin 0.5): points in `0…width` therefore
 * centre the mark on the object's position, and its `width`/`height` and
 * `getBounds()` are exactly the `width × height` box the tests assert against.
 */
export function targetChevronPoints(width: number, height: number): number[] {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const halfW = w / 2;
  const inset = halfW * 0.36;
  const arm = h * 0.5;
  return [
    0, 0,
    halfW, h,
    w, 0,
    w - inset, 0,
    halfW, h - arm,
    inset, 0,
  ];
}

/** Label painted on a slot-0 both-card VP indication
 * (`progressiveFaceOff`, RISE-0MVM8CS9S004ADDS AC1).
 *
 * Under the conveyor mechanic the slot-0 winner scores **both** cards — its
 * own as well as the loser's. The indication says so explicitly so the award
 * reads as distinct from a normal face-off (which scores only the loser).
 */
export const RISING_BOTH_CARD_VP_LABEL = 'BOTH CARDS';

/**
 * Accent colour of the both-card VP indication (a cool cyan, deliberately
 * distinct from the gold face-off winner highlight so players can tell the
 * slot-0 award apart at a glance).
 */
export const RISING_BOTH_CARD_VP_COLOUR = 0x7ad7f0;

/**
 * Label painted on a **drawn** face-off indication (RISE-0MVRMID1B0098HAY).
 *
 * An exact-strength tie is a mutual destruction: both tied cards leave and
 * neither side scores, so the panel states the draw instead of highlighting a
 * "winner" that does not exist.
 */
export const RISING_TIE_LABEL = 'DRAWN';

/**
 * Label painted on an **attrition-wiped** face-off indication (parent
 * RISE-0MVWWBT8Y009FMZ6 AC5).
 *
 * A wipe is resolved exactly like an exact-strength tie — both stacks leave and
 * neither side scores — but it is not a level contest: the higher total won the
 * battle and the damage the victor paid destroyed it too. The panel says
 * `WIPED` instead of `DRAWN` so a player can tell the two apart, which is the
 * same distinction the resolution record draws (`wipedSlots` vs `tiedSlots`).
 */
export const RISING_WIPE_LABEL = 'WIPED';

/**
 * Label painted on the timeline-shift banner when slot 0 resolves and the
 * surviving board compacts to the front (AC1).
 */
export const RISING_TIMELINE_SHIFT_LABEL = 'Timeline shifts left';

/** Background colour of a spirit card face. */
export const RISING_SPIRIT_BG = 0x1b2130;

/** Background colour of an adversary card face. */
export const RISING_ADVERSARY_BG = 0x2a1b1b;

/**
 * Background colour of a moment card face.
 *
 * A distinct violet-brown marks the moment card type apart from the blue spirit
 * and crimson adversary faces while keeping the same card family
 * (`RISE-0MWJ74HD700475S1` AC6).
 */
export const RISING_MOMENT_BG = 0x241d2e;

/** Border colour of a moment card face. */
export const RISING_MOMENT_BORDER = 0x5a4470;

/**
 * Order moment participants spirit-first so the `+N` side paints on the left.
 *
 * A two-person moment is `+N` on its spirit participant and `−N` on its
 * adversary participant, so the split is ordered by side rather than by the
 * moment's authored figure order. An unknown side sorts last, so a malformed
 * moment still paints without reordering the known participants.
 */
function sideRank(side: 'spirit' | 'adversary' | null): number {
  if (side === 'spirit') return 0;
  if (side === 'adversary') return 1;
  return 2;
}

/** Border colour of an adversary card face. */
export const RISING_ADVERSARY_BORDER = 0x5c3b3b;

/**
 * Per-slot face-off feedback painted on a surviving (winning) board card after
 * a face-off resolution (AC3).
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
 * What a board face paints beyond the card's own facts.
 *
 * Only board faces are affected: hand cards always show their own single-card
 * strength badge and no stack summary. Every face — stacked or not — badges
 * **its own** strength (`RISE-0MW122SOF006HFB7`): no face carries a stack total
 * or an `×N` count pill, and the summed total and depth read from the tooltip's
 * stack summary and the face-off panel.
 */
interface FaceSurfacingOptions {
  /**
   * This card's own **effective** strength for the badge, when attrition has
   * damaged it (RISE-0MVXY8JUX004RBAK).
   *
   * The value is resolved by the caller through the shared
   * `effectiveStrength` helper (`cardBadgeStrength` in
   * {@link ./TheRisingCardFace}), so a damaged card's badge never advertises the
   * authored strength it no longer holds. Absent for an undamaged card and for a
   * hand card, which keeps the authored badge byte-identical.
   */
  readonly strength?: number;
  /**
   * The attrition damage this card has absorbed (`0`/absent when undamaged),
   * carried so the tooltip can state the reduction next to the effective value.
   */
  readonly strengthReduction?: number;
  /**
   * Suppress this card's own strength badge entirely.
   *
   * Nothing passes this any more — every stack member, the top card included,
   * shows its own strength (`RISE-0MVTTFYF900241LO` AC5 and
   * `RISE-0MW122SOF006HFB7` AC1). It stays for callers that must mute a face
   * deliberately.
   */
  readonly hideStrength?: boolean;
  /** The stack's tooltip summary, when the card sits in a multi-card stack. */
  readonly stackSummary?: CardStackSummary;
  /**
   * The slot-bound moment whose details this board figure's tooltip carries,
   * when there is one.
   *
   * The moment itself is painted as a slot card in the side's stack/fan
   * (`paintBoardStack`); this field only feeds the figure tooltip's attached
   * moment block (RISE-0MWTXTO86004BKXJ), replacing the pre-slot-card
   * attachment chip (RISE-0MX2DW63R0026YEP). Absent on a figure on a slot with
   * no own-side moment (and on every hand card).
   */
  readonly momentId?: string;
  /**
   * The signed strength the slot-bound moment contributes to **this specific
   * character**, read from the rules-layer aura
   * ({@link slotMomentContributionForFigure}).
   *
   * Painted as the adjacent bonus icon (the moment-contribution bubble beside
   * the strength badge, RISE-0MX2DW63R0026YEP). `undefined` when no moment
   * affects this figure; the renderer consumes the rules read and never
   * re-derives it. The main strength badge excludes it
   * (`RISE-0MW122SOF006HFB7` per-face badge rule).
   */
  readonly momentBonus?: number;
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
 * Key for the duel's transient per-card strength map (AC6).
 *
 * Side, slot and card id together identify a card unambiguously while a duel
 * is in flight, since the same card id can only occupy one side/slot at a time.
 */
function duelStrengthKey(side: BoardSide, slotIndex: number, cardId: string): string {
  return `${side}:${slotIndex}:${cardId}`;
}

/** The minimal badge-circle surface the in-place repaint needs (AC3/AC4). */
interface StrengthBadgeCircleLike {
  setFillStyle(colour: number): unknown;
  setStrokeStyle(width: number, colour: number, alpha?: number): unknown;
}

/** The minimal badge-numeral surface the in-place repaint needs (AC3/AC4). */
interface StrengthBadgeNumeralLike {
  setText(text: string): unknown;
  setColor(colour: string): unknown;
}

/**
 * A container-like object that can look a child up by name.
 *
 * Only the `getByName` surface is used, so a unit test can drive the in-place
 * badge repaint with a plain fake — no Phaser scene required (AC1/AC3/AC4).
 */
export interface StrengthBadgeContainerLike {
  getByName(name: string): unknown;
}

/**
 * Repaint one card's strength badge **in place** from already-resolved values
 * (RISE-0MWBX02H2005S77V, AC1/AC3/AC4).
 *
 * Finds the card's named badge group (`strength-badge-group-<cardId>`) and
 * updates only the badge circle's fill/stroke and the numeral text — never
 * rebuilding the face, so the repaint cannot flicker (AC3). It mutates the
 * existing objects, so calling it repeatedly is idempotent and never stacks
 * duplicate badge layers (AC4).
 *
 * The mid-duel moment-contribution bubble
 * (`moment-bubble-group-<cardId>`, RISE-0MXN08L9B000GJVM) is a **sibling**
 * group of the strength badge group, so this repaint leaves it untouched:
 * only the badge's own fill, stroke and numeral change.
 *
 * Returns `true` when the badge group was found (whether or not each part was
 * present); `false` when the card has no badge group.
 *
 * @param container - the card sprite (or any `getByName`-capable stand-in).
 * @param cardId - the card whose badge changes.
 * @param displayed - the truthful strength to paint (already derived).
 * @param damaged - whether the card shows the distinct damaged stroke.
 */
export function repaintStrengthBadgeOn(
  container: StrengthBadgeContainerLike,
  cardId: string,
  displayed: number,
  damaged: boolean,
): boolean {
  const group = container.getByName(`strength-badge-group-${cardId}`) as
    | StrengthBadgeContainerLike
    | null;
  if (!group || typeof group.getByName !== 'function') return false;

  const circle = group.getByName(`strength-badge-${cardId}`) as
    | Partial<StrengthBadgeCircleLike>
    | null;
  const numeral = group.getByName(`strength-badge-numeral-${cardId}`) as
    | Partial<StrengthBadgeNumeralLike>
    | null;

  const level = badgeStrengthValue(displayed);
  if (circle && typeof circle.setFillStyle === 'function') {
    circle.setFillStyle(BADGE_COLOURS[level]);
    if (typeof circle.setStrokeStyle === 'function') {
      if (damaged) {
        circle.setStrokeStyle(2, BADGE_DAMAGED_STROKE_COLOUR, 1);
      } else {
        circle.setStrokeStyle(1.5, 0xf2ecd9, 0.85);
      }
    }
  }
  if (numeral && typeof numeral.setText === 'function') {
    numeral.setText(formatStrengthLabel(displayed));
    if (typeof numeral.setColor === 'function') {
      numeral.setColor(BADGE_NUMERAL_COLOURS[level]);
    }
  }
  return true;
}

/** A card face registered with the shared tooltip and the hover-raise router. */
interface CardTooltipEntry {
  readonly container: Phaser.GameObjects.Container;
  readonly buildContent: () => string;
}

/**
 * The painted objects of one unopposed auto-win indication
 * (RISE-0MVCQUDRE005G9B6 AC6).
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
 * The display objects of one painted slot-0 both-card VP indication
 * (`progressiveFaceOff`, AC1).
 *
 * A slot-0 resolution scores the winner for both cards, so the indication is
 * deliberately distinct from a normal face-off panel: a `BOTH CARDS` caption
 * plus the winner's `+N VP` award on a cyan backdrop. Every part is named so
 * tests can locate it via `getByName`.
 */
export interface BothCardVpIndicationView {
  /** The board slot this both-card award belongs to (always slot 0). */
  readonly slotIndex: number;
  /** The winning side (the side that scored both cards). */
  readonly side: BoardSide;
  /** The container holding the whole indication (named `both-card-vp-indicator-<slot>`). */
  readonly container: Phaser.GameObjects.Container;
  /** The `BOTH CARDS` caption (`both-card-vp-label-<slot>`). */
  readonly label: Phaser.GameObjects.Text;
  /** The `+N VP` award badge (`both-card-vp-badge-<slot>`). */
  readonly vpBadge: Phaser.GameObjects.Text;
}

/**
 * The display objects of the timeline-shift banner (AC1).
 *
 * Painted while a slot-0 conveyor shift is presented; cleared with the rest of
 * the resolution overlays so no display object outlives the beat (AC5).
 */
export interface TimelineShiftIndicationView {
  /** The container holding the banner (named `timeline-shift-indicator`). */
  readonly container: Phaser.GameObjects.Container;
  /** The banner label (`timeline-shift-label`). */
  readonly label: Phaser.GameObjects.Text;
}

/**
 * The display objects of the dedicated **final-chance** banner
 * (RISE-0MX1TBYQ4005NWI3 AC6).
 *
 * A neutral banner — not the red illegal-move toast — that names whose single
 * final turn it is and the consequence. Painted when the wall completes and
 * cleared when the chance settles or is broken.
 */
export interface FinalChanceIndicationView {
  /** The container holding the banner (named `final-chance-indicator`). */
  readonly container: Phaser.GameObjects.Container;
  /** The banner label (`final-chance-label`). */
  readonly label: Phaser.GameObjects.Text;
}

/**
 * Format a side's support read-out for the face-off panel (parent AC5).
 *
 * **Moved** to `TheRisingDamageReadout` so the pure text builder can be
 * unit-tested without Phaser; re-exported here for existing importers.
 */
export { formatSupportReadOut } from '../TheRisingDamageReadout';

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
  /**
   * The player stack's member count (`face-off-player-count-<slot>`), painted as
   * `×N` so a total is never read as the strength of one card
   * (RISE-0MVSRUEZ0009O4QG, parent AC5).
   */
  readonly playerCountText: Phaser.GameObjects.Text;
  /** The adversary stack's member count (`face-off-adversary-count-<slot>`). */
  readonly adversaryCountText: Phaser.GameObjects.Text;
  /**
   * The player's support read-out (`face-off-player-support-<slot>`): the
   * eligible helper strengths plus that side's support bonus, straight from
   * the record (parent AC5). Empty when the player had no support.
   */
  readonly playerSupportText: Phaser.GameObjects.Text;
  /**
   * The adversary's support read-out (`face-off-adversary-support-<slot>`):
   * the eligible helper strengths plus that side's support bonus, straight
   * from the record (parent AC5). Empty when the adversary had no support.
   */
  readonly adversarySupportText: Phaser.GameObjects.Text;
  /** The contest divider (`face-off-divider-<slot>`). */
  readonly divider: Phaser.GameObjects.Rectangle;
  /** The highlight behind the winning side's strength (`face-off-winner-highlight-<slot>`). */
  readonly winnerHighlight: Phaser.GameObjects.Rectangle;
  /** The `+N VP` badge on the winning side (`face-off-vp-badge-<slot>`). */
  readonly vpBadge: Phaser.GameObjects.Text;
  /**
   * The damage the **player** took (`face-off-player-damage-<slot>`), painted
   * on the player's row.
   *
   * Present only when the symmetric exchange cost the player at least one
   * point, so a damage-free panel paints no extra object.
   */
  readonly playerDamageText?: Phaser.GameObjects.Text;
  /**
   * The damage the **adversary** took (`face-off-adversary-damage-<slot>`),
   * painted on the adversary's row (see {@link playerDamageText}).
   */
  readonly adversaryDamageText?: Phaser.GameObjects.Text;
}

/**
 * The display name of a moment's face on one surface.
 *
 * The hand and the board paint the same {@link TheRisingRenderer.renderMomentFace}
 * container, named by surface so a spec (or a debug session) can tell a moment
 * the player is holding from one attached to a board figure — and so a
 * regression that paints a moment as a figure fails on the name it looked for
 * (RISE-0MWSD365I008AC70 AC1/AC5).
 *
 * @param zone Where the face is painted (`hand` or `board`).
 * @param momentId The moment card id.
 */
export function momentFaceName(zone: 'hand' | 'board', momentId: string): string {
  return `${zone}-moment-${momentId}`;
}

/**
 * The display name of a hidden moment's card back.
 *
 * A moment has no portrait, so its face-down treatment is the adversary deck
 * back a hidden figure shows; it is named after the **moment** id so the row's
 * sprite lookup keeps working and a spec can prove the face is not painted
 * (RISE-0MWSD365I008AC70 AC2/AC5).
 */
export function momentCardBackName(momentId: string): string {
  return `adversary-${momentId}`;
}

/**
 * The display name a card's painted **face** carries on one surface.
 *
 * A figure's face is `<zone>-spirit-<id>` (it needs nothing more than its own
 * id); a moment's is its moment face (`hand-moment-<id>` / `board-moment-<id>`,
 * {@link momentFaceName}). Both the painters ({@link TheRisingRenderer} builds
 * a face through `renderSpiritFace` / `renderMomentFace`) and the row lookups
 * ({@link TheRisingRenderer.findSpiritSprite}) name a card through this one
 * function, so a lookup can never miss the face a repaint just painted — the
 * drift that made a drawn moment unfindable and its flight a no-op
 * (RISE-0MWT53JRE0080EAK AC3).
 *
 * @param zone Where the face is painted (`hand` or `board`).
 * @param cardId The card id — a figure id or a moment id.
 */
export function cardFaceName(zone: 'hand' | 'board', cardId: string): string {
  return isMomentId(cardId) ? momentFaceName(zone, cardId) : `${zone}-spirit-${cardId}`;
}

/**
 * The display names a board figure's moment-contribution bubble carries
 * (RISE-0MXN08L9B000GJVM AC6).
 *
 * The bubble is a named `group` holding a `circle` and its `numeral`, each
 * named after the **card** the bubble is painted on (not the moment, because
 * the bubble is part of the figure's face and the same moment could in
 * principle decorate more than one face): `moment-bubble-group-<cardId>`,
 * `moment-bubble-<cardId>` and `moment-bubble-numeral-<cardId>`, matching the
 * `strength-badge-*` idiom beside it. The browser specs and the renderer both
 * resolve these names through this one helper, so they can never drift.
 */
export interface MomentBubbleNames {
  /** The bubble group added to the card-face container. */
  readonly group: string;
  /** The bubble circle. */
  readonly circle: string;
  /** The signed-value numeral painted inside the bubble. */
  readonly numeral: string;
}

/**
 * The display names of a board figure's moment-contribution bubble.
 *
 * @param cardId The figure card the bubble is painted on.
 */
export function momentBubbleNames(cardId: string): MomentBubbleNames {
  return {
    group: `moment-bubble-group-${cardId}`,
    circle: `moment-bubble-${cardId}`,
    numeral: `moment-bubble-numeral-${cardId}`,
  };
}

/**
 * The moment id a discard pile's top card must paint.
 *
 * `PileView` paints a pile's top card from a **texture**, so a figure is
 * always legible; a moment has no portrait texture and its face is a
 * `Container` (`renderMomentFace`). This is the single decision that routes a
 * discard top to the moment face, and it is deliberately pure so the routing
 * can be pinned without Phaser: a figure id, an empty pile or an id that looks
 * like a moment but has no moment card behind it all return `undefined` and
 * keep the pile's existing texture treatment (RISE-0MWSD32PZ002W1TY AC1/AC3).
 *
 * @param topCardId The id on top of the pile, if any.
 * @returns The moment id to paint, or `undefined` for a figure/empty top.
 */
export function discardTopMomentId(topCardId: string | undefined): string | undefined {
  if (!topCardId || !isMomentId(topCardId)) return undefined;
  return findMomentById(topCardId) ? topCardId : undefined;
}

/**
 * The display name of the moment face painted over one side's discard pile.
 *
 * Stable so a spec can find the painted top by name (and so a regression that
 * stops painting it fails loudly) — the same convention the hand and board
 * moment faces use (`hand-moment-<id>`, `board-moment-<id>`).
 */
export function discardMomentFaceName(side: BoardSide, momentId: string): string {
  return `discard-moment-${side}-${momentId}`;
}

/** The stable name of the HUD End turn button container. */
export const RISING_END_TURN_BUTTON_NAME = 'rising-end-turn-button';
/** The visible label and accessible name of the HUD End turn button. */
export const RISING_END_TURN_BUTTON_LABEL = 'End turn';
/** The tooltip copy explaining the End turn button's action. */
export const RISING_END_TURN_BUTTON_TOOLTIP =
  'End the current turn and pass the round to the adversary.';
/** The button's fixed dimensions, centred on the layout anchor. */
export const RISING_END_TURN_BUTTON_WIDTH = 96;
export const RISING_END_TURN_BUTTON_HEIGHT = 28;

/** Optional construction overrides for {@link TheRisingRenderer}. */
export interface TheRisingRendererOptions {
  /**
   * Whether to build the HUD End turn button. Defaults to the turn-draw flag
   * ({@link getTurnDraw}); the scene supplies the same value explicitly.
   */
  readonly createEndTurnButton?: boolean;
}

/**
 * Renders the The Rising board and HUD.
 *
 * The renderer is a thin, state-driven view: call {@link setState} then
 * {@link refreshAll} to repaint. It owns the display objects and destroys them
 * in {@link destroy}.
 */
export class TheRisingRenderer {
  /** The player's spirit draw deck (pile of remaining cards, green back). */
  public readonly drawDeckPile: PileView;
  /** The adversary's draw deck (pile of remaining cards, orange back). */
  public readonly adversaryDeckPile: PileView;
  /**
   * The player's **face-up** discard pile (RISE-0MVLJDY46000S9I7 AC2).
   *
   * Sits to the right of the player hand at the far right of the bottom row,
   * driven by `state.playerDiscard`; the
   * top card's portrait is painted face-up (never a card back) and the count
   * repaints on every state change that moves a card into the pile.
   */
  public readonly playerDiscardPile: PileView;
  /**
   * The adversary's **face-up** discard pile (AC2).
   *
   * Rendered to the right of the adversary hand at the far right of the top
   * row, driven by `state.adversaryDiscard`;
   * the adversary's discards stay visible to the player (public information).
   */
  public readonly adversaryDiscardPile: PileView;
  /** Cards held in the player's hand (starting hand plus draws). */
  public readonly handView: HandView;
  /** Cards held in the adversary's hand (cap {@link HAND_CAP}). */
  public readonly adversaryHandView: HandView;
  /**
   * The scene's shared sound manager, handed to the player hand view.
   *
   * The player row is the only reorderable row, and its engine reorder commit
   * plays `sfx-card-swap` through this manager so mute/volume are honoured
   * (RISE-0MWCQA5VB003H029 AC1). The adversary row shares the `createRow`
   * factory but never receives it, so it can never reorder or play the SFX.
   */
  private readonly soundManager: SoundManager | null;

  /** HUD: the player's victory-point total. */
  public readonly playerVpText: Phaser.GameObjects.Text;
  /** HUD: the adversary's victory-point total. */
  public readonly adversaryVpText: Phaser.GameObjects.Text;
  /**
   * The full-screen arena backdrop container (parent AC1/AC4).
   *
   * Created once per renderer under {@link RISING_ARENA_BACKDROP_DEPTH} and
   * sized to the live viewport; hidden until the animator reveals the stage,
   * so the tableau plays normally and the arena covers it only while a
   * face-off resolution presents. The container is public so the animator can
   * fade/show it without reaching into presentation internals.
   */
  public readonly arenaBackdrop: Phaser.GameObjects.Container;

  /**
   * The HUD End turn button (RISE-0MXN5P81T0097O33), or `null` when the
   * turn-draw flag is off. Created through the shared `createActionButton`
   * helper and parented to the scene's HUD container.
   */
  private endTurnButton: Phaser.GameObjects.Container | null = null;
  /** Whether the End turn button is currently enabled (accepts a press). */
  private endTurnEnabled = false;
  /** The scene-supplied press handler invoked when the button is enabled. */
  private endTurnPressHandler: (() => void) | null = null;

  private readonly scene: Phaser.Scene;
  private readonly layout: TheRisingLayout;
  private readonly rosterById: ReadonlyMap<string, Spirit>;
  private readonly adversaryById: ReadonlyMap<string, Adversary>;
  /** Era chapter titles, keyed by era id, for the card tooltip. */
  private readonly eraTitleById: ReadonlyMap<string, string>;
  private readonly drawDeckModel = new SpiritPileModel();
  private readonly adversaryDeckModel = new SpiritPileModel();
  private readonly playerDiscardModel = new SpiritPileModel();
  private readonly adversaryDiscardModel = new SpiritPileModel();
  /**
   * Discard piles whose displayed top is being **held** while a card flies to
   * them, keyed by side.
   *
   * A discard repaints its pile immediately (`PileView.update()` swaps the top
   * texture), which would show the discarded card on the pile *and* in flight
   * at the same time. While a side is held, the pre-discard look captured by
   * {@link holdDiscardPile} is re-applied after every repaint, so the card
   * reads as **off the pile** until {@link releaseDiscardPile} repaints it from
   * the now-current state on landing (RISE-0MW18M9NJ0094BUY AC1/AC5).
   */
  private readonly discardPileHolds = new Map<
    BoardSide,
    { textureKey: string; alpha: number; countText: string; momentId?: string }
  >();
  /**
   * The moment face painted over each side's discard pile, keyed by side.
   *
   * A moment's face is a `Container`, not a texture, so the shared `PileView`
   * cannot paint one: the renderer overlays it on the pile and keeps the
   * pile's own back texture underneath as the substrate (which already
   * degrades gracefully in an asset-less run). Held while a discard flight is
   * in the air and rebuilt on every repaint, so the entry never outlives the
   * top face it belongs to (RISE-0MWSD32PZ002W1TY AC1/AC4).
   */
  private readonly discardMomentFaces = new Map<BoardSide, Phaser.GameObjects.Container>();
  /**
   * Whether the adversary's hand renders face-down (its own orange deck back).
   *
   * Defaults to `true`: the adversary's hand is hidden information, so the
   * shared board is the only public face (RISE-0MVCFSM9B0019M8L AC1); a
   * face-down card paints `deckBackKey('adversary')`, the same back the
   * adversary draw deck paints (RISE-0MVLFH6R6005P4AP). The
   * dev-only "Reveal AI Cards" debug tool flips this at runtime; the flag is
   * never persisted and resets to `true` with every fresh renderer.
   */
  private _adversaryFacesHidden = true;

  /**
   * Whether the adversary's hand is currently rendered face-down (true) or
   * face-up (false). Read by the debug tool's live description and tests.
   */
  get adversaryFacesHidden(): boolean {
    return this._adversaryFacesHidden;
  }

  /**
   * Set the adversary-hand rendering mode and repaint the row in place.
   *
   * Only the adversary-hand row is rebuilt; the draw deck, player hand, board
   * and HUD are untouched (RISE-0MVCFSM9B0019M8L: presentation-only change).
   *
   * @param hidden `true` renders face-down (default), `false` reveals the faces.
   */
  setAdversaryFacesHidden(hidden: boolean): void {
    if (hidden === this._adversaryFacesHidden) return;
    this._adversaryFacesHidden = hidden;
    this.adversaryHandView.setCards(
      this.toCards(this.resolveAdversaryHandCards(this.state.adversaryHand)),
    );
    // The rebuild reset every card to `depth = index`; restore the hand band.
    this.applyHandDepths(this.adversaryHandView);
  }

  /**
   * Visible board-slot placeholders, in slot-index order.
   *
   * One card-sized outlined rectangle per shared-board slot, painted behind the
   * two cards of each slot to advertise the placement targets.
   */
  private boardSlotRects: Phaser.GameObjects.Rectangle[] = [];

  /**
   * The legal-target glows currently painted around occupied slots' top cards
   * (RISE-0MVWNYZBI002LA5P). Owned and replaced only by
   * {@link setBoardSlotHighlights}; never interactive, so a glow can never
   * intercept input aimed at a card, a drop zone or the tooltip.
   */
  private boardTargetGlows: Phaser.GameObjects.Rectangle[] = [];

  /**
   * The legal-target chevrons currently painted over legal occupied slots
   * (RISE-0MVWNZ21U003TK8S). Owned and replaced only by
   * {@link setBoardSlotHighlights}; static and never interactive, so a chevron
   * can never intercept input aimed at a card, a drop zone or the tooltip.
   */
  private boardTargetChevrons: Phaser.GameObjects.Polygon[] = [];

  /**
   * The outline painted around the **selected** player board stack while it is
   * awaiting a move target (RISE-0MWKKHOJD006J5JW). Owned and replaced only by
   * {@link setBoardStackSelection}; never interactive, so it can never
   * intercept input aimed at a card or a drop zone.
   */
  private boardStackSelection: Phaser.GameObjects.Rectangle | null = null;

  /**
   * The year-span labels currently painted on occupied slots, in slot order
   * (RISE-0MX0I5F5N009L4KR).
   *
   * Owned and replaced only by {@link paintSlotYearSpan} during
   * {@link rebuildBoard}, and emptied by {@link clearBoard} with the board they
   * annotate, so a repaint can never stack a second label on the same slot. The
   * label is presentation only and never interactive, so it can never intercept
   * input aimed at a card, a drop zone or the tooltip.
   */
  private boardYearSpans: Phaser.GameObjects.Text[] = [];

  /**
   * On-screen centres of the shared board slots, derived once from the layout.
   *
   * The board band's `left`/`right` anchors mark the row envelope; see
   * {@link boardSlotCentres} for the spacing contract.
   */
  private readonly boardSlotPositions: readonly { x: number; y: number }[];
  /** Every rendered board card, per side/slot. */
  private boardSprites: BoardCardSprite[] = [];

  private _reducedMotion = false;

  /**
   * Whether reduced motion is requested (mirrors the animator's flag).
   *
   * The scene sets this alongside `animator.reducedMotion`
   * (RISE-0MWBX02H2005S77V). It is presentation only: {@link repaintCardStrength}
   * is a no-op while it is `true`, because a reduced-motion face-off resolves on
   * one tick and the settled repaint already paints every badge at its final
   * value — there is no mid-animation reduction to show.
   *
   * The setter also forwards the flag to both hand views, so a reorder driven
   * through the engine's public API snaps instantly instead of tweening
   * (RISE-0MWCQA5VB003H029 AC1).
   */
  get reducedMotion(): boolean {
    return this._reducedMotion;
  }

  set reducedMotion(value: boolean) {
    this._reducedMotion = value;
    this.handView?.setReducedMotion(value);
    this.adversaryHandView?.setReducedMotion(value);
  }

  /**
   * The duel's per-card strength display, keyed by `side:slotIndex:cardId`.
   *
   * Written by {@link repaintCardStrength} on every exchange so a unit/browser
   * test can read the mid-animation state without reaching into Phaser display
   * objects (AC6). It is transient presentation state — cleared whenever the
   * board is rebuilt — and never affects rules, state or save data.
   */
  private readonly duelCardStrength = new Map<string, number>();
  /**
   * The animated sprites a duel has staged that are **not** in
   * {@link boardSprites}, keyed by `side:cardId` (RISE-0MWJNHO9O000C8C1).
   *
   * During a decided face-off the losing card fights as a **detached** board
   * sprite ({@link detachBoardCardById}) or a fresh
   * {@link createDisposalFlightGhost} ghost, neither of which is tracked in
   * {@link boardSprites}. Both are registered here so
   * {@link repaintCardStrength} can reach them and count their badge down
   * through the duel exchanges — the same truthful repaint the attacker's
   * board sprite gets. A one-card-id key is unambiguous (a card occupies one
   * side at a time) and a fresh staging overwrites any earlier entry, so the
   * map never advertises a stale sprite. Transient presentation state — never
   * read by a rule.
   */
  private readonly transientDuelSprites = new Map<string, Phaser.GameObjects.Container>();
  /**
   * Grouped multi-card selection highlights, one per selected hand card
   * (RISE-0MVSRUFHX004YPO6).
   *
   * Painted behind the cards so the selection reads as a group without tinting
   * any card face; cleared and rebuilt whenever the selection changes or the
   * hand row is repainted.
   */
  private handSelectionHighlights: Phaser.GameObjects.Rectangle[] = [];
  /**
   * Compatibility highlights, one per hand card compatible with the whole
   * current selection (RISE-0MWBXAM3N004S0ZJ).
   *
   * A fainter, semi-transparent variant of the selection highlight, painted
   * behind **non-selected** cards only; cleared and rebuilt with every
   * selection change or hand repaint. Presentation only — placement legality
   * is untouched.
   */
  private compatibleHandHighlights: Phaser.GameObjects.Rectangle[] = [];

  /**
   * Retire-selection rings, one per member of the selected timeline stack
   * (RISE-0MWKLL30H008RCHX).
   *
   * The rings are a cool cyan (distinct from the hand selection and the legal
   * drop highlight) and mark the whole stack the player selected for retiring,
   * including the members hidden behind the top card. They are painted above
   * each card, are never interactive, and are cleared and rebuilt whenever the
   * selection changes or the board is repainted.
   */
  private timelineSelectionHighlights: Phaser.GameObjects.Rectangle[] = [];

  /**
   * The slot index currently painted as the retire selection, or `null`.
   *
   * Mirrors the controller's selection so a repaint can restore the rings and
   * a selection change can withdraw them. Presentation only: the controller
   * owns the selection and its legality.
   */
  private timelineSelectionSlot: number | null = null;

  /**
   * The `N selected` read-out above the hand row, or `null` while fewer than
   * two cards are selected.
   *
   * Public so the interaction tests can read the surfaced selection count
   * without reaching into private state.
   */
  public handSelectionCountText: Phaser.GameObjects.Text | null = null;
  /** Painted per-slot resolution indications, keyed by board slot (AC1). */
  private faceOffIndications = new Map<number, FaceOffIndicationView | AutoWinIndicationView>();
  /** Slot-0 both-card VP indications (`progressiveFaceOff`, AC1). */
  private bothCardVpIndications = new Map<number, BothCardVpIndicationView>();
  /** The live timeline-shift banner, or `null` when no shift is presented. */
  private timelineShiftIndication: TimelineShiftIndicationView | null = null;
  /** The live final-chance banner, or `null` when no final chance is pending. */
  private finalChanceIndication: FinalChanceIndicationView | null = null;
  /**
   * Every card face carrying the shared tooltip, in creation (= paint) order.
   *
   * Newest-last, so {@link cardTooltipEntryAt} can walk it backwards and let an
   * overlapping later card (a stack's top face) win the pointer.
   */
  private cardTooltipCards: CardTooltipEntry[] = [];
  /**
   * The card-tooltip hover-intent rule (RISE-0MWNEACUU009KOTH).
   *
   * Holds which face the tooltip belongs to (pending **or** shown) and when
   * that face's dwell completes, so the router can tell "still waiting" from
   * "already up" without guessing. The engine's `TooltipManager` owns the
   * timer itself; see {@link CardTooltipDwell}.
   */
  private readonly cardTooltipDwell = new CardTooltipDwell();
  /**
   * The covered board card currently raised by hover, or `undefined`.
   *
   * At most one card is raised board-wide: the card owns the hover (and the
   * tooltip) while the pointer stays inside the overlap of its **resting** and
   * **raised** fan faces (`raisedCardOwnsPoint`), and is restored
   * to its resting fan transform before another is raised or on dismissal
   * (RISE-0MW11SN8O005WV49 AC1–AC3). The raise is reconciled with the live
   * pointer once per frame as well as on every pointer event, so it can never
   * outlive the pointer leaving the face (`onCardTooltipTick`,
   * RISE-0MW6M69LE004Z0QG).
   */
  private raisedCard?: {
    readonly entry: CardTooltipEntry;
    readonly side: BoardSide;
    readonly slot: number;
    readonly index: number;
    readonly depth: number;
    readonly restDepth: number;
    /**
     * The card's display-list index at rest, captured before the raise.
     *
     * Board cards all rest on the Phaser default depth `0`, so a stack's
     * z-order is its display-list (paint) order; the raise reorders the list
     * and the restore must re-insert the card here (see
     * {@link restoreDisplayListIndex}).
     */
    readonly restListIndex: number;
  };
  /** Whether the scene pointer is already wired to the tooltip router. */
  private cardTooltipPointerWired = false;
  /**
   * Whether the compact `Initiate Face-Off?` confirmation dialog is open
   * (RISE-0MY64FNEJ002XHLK). The dialog sits in the lower band over the hand
   * row, so while it is open the cards beneath it are not hoverable: the
   * pointer router must not raise a card or arm a tooltip dwell for a card the
   * player is not actually looking at.
   */
  private faceOffConfirmationOpen = false;
  /** The whole-face trigger rectangle, in card-local coordinates. */
  private readonly cardTooltipFaceRect = risingCardFaceRect();
  /** Reusable transform scratches for the whole-face pointer test. */
  private readonly cardTooltipMatrix = new Phaser.GameObjects.Components.TransformMatrix();
  /** Second face frame for the raised-card ownership test (rest + raised). */
  private readonly cardTooltipRaiseMatrix =
    new Phaser.GameObjects.Components.TransformMatrix();
  private readonly cardTooltipParentMatrix =
    new Phaser.GameObjects.Components.TransformMatrix();
  private readonly cardTooltipPoint = new Phaser.Math.Vector2();
  /** Scratch world point for the per-frame pointer reconciliation. */
  private readonly cardHoverTickPoint = new Phaser.Math.Vector2();
  private state: RisingState;

  constructor(
    scene: Phaser.Scene,
    state: RisingState,
    layout: TheRisingLayout,
    soundManager: SoundManager | null = null,
    options: TheRisingRendererOptions = {},
  ) {
    this.scene = scene;
    this.state = state;
    this.layout = layout;
    this.soundManager = soundManager;
    this.boardSlotPositions = boardSlotCentres(layout.board, BOARD_SLOT_COUNT);
    this.rosterById = new Map(ROSTER.spirits.map((spirit) => [spirit.id, spirit]));
    this.adversaryById = new Map(ADVERSARIES.map((adversary) => [adversary.id, adversary]));
    this.eraTitleById = new Map(ROSTER.eras.map((era) => [era.id, era.title]));

    this.playerVpText = this.createHudText(layout.hud.playerVp, 'rising-player-vp');
    this.adversaryVpText = this.createHudText(layout.hud.adversaryVp, 'rising-adversary-vp');

    // The End turn button (RISE-0MXN5P81T0097O33): the visible pass
    // affordance, built only when the turn-draw flag is on. With the flag off
    // no button exists at all (AC4). It sits directly above the player's
    // discard pile (producer review 2026-12-28), parented to the HUD layer.
    if (options.createEndTurnButton ?? getTurnDraw()) {
      this.createEndTurnButton(layout.endTurn.center);
    }

    // The player pile paints the game's green back and a bare-numeral count
    // (the "Draw Deck" caption is gone, AC4). The texture is registered during
    // the scene's `preload()`; the scene's create-guard covers asset-less
    // runs.
    this.drawDeckPile = new PileView(scene, {
      x: layout.drawDeck.center.x,
      y: layout.drawDeck.center.y,
      countColor: '#b9a97f',
      emptyTexture: RISING_PLAYER_BACK_KEY,
      cardTextureFn: () => RISING_PLAYER_BACK_KEY,
    });
    this.drawDeckPile.setPile(this.drawDeckModel);

    // A second visible pile for the adversary deck, at the same column as the
    // player deck and level with the adversary hand, with the orange back and
    // its own live bare-numeral count (AC2/AC3).
    this.adversaryDeckPile = new PileView(scene, {
      x: layout.adversaryDeck.center.x,
      y: layout.adversaryDeck.center.y,
      countColor: '#b9a97f',
      emptyTexture: RISING_ADVERSARY_BACK_KEY,
      cardTextureFn: () => RISING_ADVERSARY_BACK_KEY,
    });
    this.adversaryDeckPile.setPile(this.adversaryDeckModel);

    // The player's face-up discard pile sits to the right of the player hand,
    // at the far right of the bottom row (RISE-0MX5UZAX4001TQ8K AC1). Its top
    // card paints the discarded spirit's portrait — face-up — so a player can
    // always read what was discarded;
    // an empty pile shows the ghosted green back.
    this.playerDiscardPile = new PileView(scene, {
      x: layout.discard.center.x,
      y: layout.discard.center.y,
      countColor: '#b9a97f',
      emptyTexture: RISING_PLAYER_BACK_KEY,
      cardTextureFn: (top) => this.resolveDiscardTopTexture(String(top), 'spirit'),
    });
    this.playerDiscardPile.setPile(this.playerDiscardModel);

    // The adversary's face-up discard pile to the right of the adversary hand,
    // at the far right of the top row: the same
    // PileView treatment, resolving the adversary portrait as the top face.
    this.adversaryDiscardPile = new PileView(scene, {
      x: layout.adversaryDiscard.center.x,
      y: layout.adversaryDiscard.center.y,
      countColor: '#b9a97f',
      emptyTexture: RISING_ADVERSARY_BACK_KEY,
      cardTextureFn: (top) => this.resolveDiscardTopTexture(String(top), 'adversary'),
    });
    this.adversaryDiscardPile.setPile(this.adversaryDiscardModel);

    this.handView = this.createRow(
      layout.hand,
      (card) => this.renderHandCard('hand', card),
      { reorderEnabled: true },
    );
    this.adversaryHandView = this.createRow(layout.adversaryHand, (card) =>
      this.renderAdversaryHandCard(card),
    );

    // The full-screen arena backdrop (parent AC1/AC4): a black + two-tone
    // border container covering the live viewport, hidden until the animator
    // reveals the stage. The texture guard ensures a headless or asset-less
    // renderer still paints the deterministic fallback stage.
    this.arenaBackdrop = this.createArenaBackdropContainer(layout);

    this.refreshAll();
  }

  /** Update the state the renderer paints from. */
  setState(state: RisingState): void {
    this.state = state;
  }

  /**
   * The HUD End turn button container, or `null` when the turn-draw flag is
   * off (RISE-0MXN5P81T0097O33 AC2/AC4).
   */
  getEndTurnButton(): Phaser.GameObjects.Container | null {
    return this.endTurnButton;
  }

  /**
   * Set whether the HUD End turn button is enabled. Disabled dims the button
   * and switches its background non-interactive; the press callback also
   * refuses while disabled, so a press can never dispatch (AC3).
   */
  setEndTurnEnabled(enabled: boolean): void {
    const next = enabled === true;
    this.endTurnEnabled = next;
    const button = this.endTurnButton;
    if (!button) return;
    button.setAlpha(next ? 1 : 0.5);
    const background = button.list?.[0] as
      | (Phaser.GameObjects.Rectangle & {
          setInteractive?: (config?: { useHandCursor?: boolean }) => unknown;
          disableInteractive?: () => unknown;
        })
      | undefined;
    if (!background) return;
    if (next) {
      background.setInteractive?.({ useHandCursor: true });
    } else {
      background.disableInteractive?.();
    }
  }

  /**
   * Register the scene's press handler for the HUD End turn button (AC5).
   * Passing `null` clears it.
   */
  setEndTurnPressHandler(handler: (() => void) | null): void {
    this.endTurnPressHandler = handler;
  }

  /** Expose the current layout (used by tests and the turn controller). */
  getLayout(): TheRisingLayout {
    return this.layout;
  }

  /**
   * Return the rendered display object for a card in the hand, or on the shared
   * board, or `undefined` when it is not currently rendered there.
   *
   * A hand is a **composed** row: it holds figure ids and moment ids alike
   * (RISE-0MWR1A414003RSF3), so the hand lookup resolves either kind through
   * {@link cardFaceName} — a figure's `hand-spirit-<id>` face or a moment's
   * `hand-moment-<id>` one (RISE-0MWT53JRE0080EAK AC3). The board lookup also
   * matches a slot-bound moment's `board-moment-<id>` face (by its moment id in
   * {@link boardSprites}, RISE-0MX2DW63R0026YEP), so both card kinds are
   * findable on the timeline.
   */
  findSpiritSprite(
    zone: 'hand' | 'board',
    spiritId: string,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    if (zone === 'hand') {
      // A composed hand holds figure ids **and** moment ids, so the lookup
      // accepts both face names for any id: the kind-correct name
      // (`{@link cardFaceName}` — `hand-spirit-<id>` / `hand-moment-<id>`) and
      // the figure name, which keeps the rejection shake, the discard flight
      // and the draw's deal flight working for either card type
      // (RISE-0MWSJOXOJ004S00L AC1, RISE-0MWT53JRE0080EAK AC3).
      const names = [cardFaceName('hand', spiritId), `hand-spirit-${spiritId}`];
      return (
        this.handView.getSprites() as Array<
          Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform
        >
      ).find((sprite) => names.includes(sprite.name));
    }
    const entry = this.boardSprites.find(
      (candidate) => candidate.cardId === spiritId && candidate.side === 'player',
    );
    return entry?.sprite;
  }

  /**
   * Return the rendered **top** card at a shared-board slot for one side, or
   * `undefined` when the slot is empty on that side.
   *
   * Under stacking a slot holds a fan of same-side cards, so "the card at the
   * slot" is the **top** of the stack — its last member, painted last so it
   * covers the members below it. A slot-bound moment joins the fan as its top
   * card (RISE-0MX2DW63R0026YEP), so a moment-bearing side returns the moment
   * face here; use {@link findBoardCardAtSlot} to resolve a specific figure by
   * id. Every member paints its **own** strength badge and no face paints the
   * stack's total strength or an `×N` count (`RISE-0MW122SOF006HFB7`); the
   * summed strength and depth stay discoverable through the card tooltip's
   * stack summary. Use {@link findBoardStack} when every member matters.
   */
  findBoardCard(
    side: BoardSide,
    slotIndex: number,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    for (let index = this.boardSprites.length - 1; index >= 0; index -= 1) {
      const candidate = this.boardSprites[index];
      if (candidate && candidate.side === side && candidate.slotIndex === slotIndex) {
        return candidate.sprite;
      }
    }
    return undefined;
  }

  /**
   * Return every rendered card of a side's stack at a slot, **bottom → top**.
   *
   * The resolution beats treat a losing stack as one unit — every member splits
   * and leaves together — so they need the whole stack, not just its top card
   * (RISE-0MVSRUEZ0009O4QG, parent AC5). A slot-bound moment joins the fan as
   * its top card (RISE-0MX2DW63R0026YEP), so a moment-bearing side includes the
   * `board-moment-<id>` face last. `[]` when the side is empty.
   */
  findBoardStack(
    side: BoardSide,
    slotIndex: number,
  ): readonly Phaser.GameObjects.Container[] {
    return this.boardSprites
      .filter((candidate) => candidate.side === side && candidate.slotIndex === slotIndex)
      .map((candidate) => candidate.sprite);
  }

  /**
   * Return the rendered board card for one side by **card id**, with the slot
   * it now occupies, or `undefined` when that card is no longer on the board.
   *
   * Resolution records name cards by id, not by the slot they sat in when the
   * contest was recorded — an immediate cascade can shift the timeline between
   * the record and its presentation. The arena staging locates
   * its card sprites this way so a shifted or removed card degrades
   * gracefully instead of staging the wrong card.
   */
  findBoardCardAtSlot(
    side: BoardSide,
    cardId: string,
  ): {
    slotIndex: number;
    sprite: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform;
  } | undefined {
    const entry = this.boardSprites.find(
      (candidate) => candidate.side === side && candidate.cardId === cardId,
    );
    return entry ? { slotIndex: entry.slotIndex, sprite: entry.sprite } : undefined;
  }

  /**
   * The shared-board slot a rendered board card container currently occupies,
   * or `undefined` when the container is not a live board card.
   *
   * Resolved from the live {@link boardSprites} model **at call time** — never
   * captured at paint time — so an input handler wired once can never point at
   * a slot a card has since left: a cascade shift re-maps an
   * entry without a repaint, and the entry is dropped together with the
   * container's destruction (RISE-0MWBX8G3M004PTKD AC1). The turn controller
   * uses it to make every occupying card's click resolve to the slot it
   * actually stands in.
   */
  boardCardSlotIndex(container: Phaser.GameObjects.Container): number | undefined {
    const entry = this.boardSprites.find((candidate) => candidate.sprite === container);
    return entry?.slotIndex;
  }

  /**
   * The live hand position of a rendered hand face, or `-1` when it is not in
   * the hand row.
   *
   * Resolved from {@link handView} **at call time** rather than captured at
   * paint time, so an animated reorder (the sprites keep their objects in a new
   * order) can never make a right-click target the card the pressed face used
   * to show (RISE-0MWO84ESU0088F0P AC1).
   */
  handIndexForSprite(gameObject: Phaser.GameObjects.GameObject): number {
    return this.handView.getSprites().indexOf(gameObject);
  }

  /**
   * The renderer-supplied facts the context-menu model composes with.
   *
   * The renderer owns the shared era-title lookup, so the menu's detail block
   * resolves a chapter title exactly as its tooltip does.
   */
  contextMenuFacts(): ContextMenuRendererFacts {
    return { eraTitleFor: (eraId: string) => this.eraTitleFor(eraId) };
  }

  /** The era chapter title the tooltip and the context menu both resolve. */
  eraTitleFor(eraId: string): string {
    return this.eraTitleById.get(eraId) ?? eraId;
  }

  /**
   * Build the context-menu request for a right-clicked **hand** face.
   *
   * The hand index is resolved from the live hand row at call time (never a
   * captured paint-time index) and the menu is built from the current state, so
   * a repaint or a shifted card can never make the menu act on the wrong card
   * (RISE-0MWO84ESU0088F0P AC1). The pressed card's pending multi-card
   * selection is supplied by the caller, because the selection is the
   * controller's model — the menu mirrors the gesture rule rather than
   * inventing one.
   *
   * @returns The request, or `null` when the face is not a live hand card or
   *   the card offers no menu (a moment, out of scope for this item).
   */
  contextMenuForHand(
    gameObject: Phaser.GameObjects.GameObject,
    selectedHandIndexes: readonly number[],
    position: ContextMenuPointerPosition,
  ): ContextMenuRequest | null {
    const handIndex = this.handIndexForSprite(gameObject);
    if (handIndex < 0) return null;
    const model = buildHandCardMenu(handIndex, this.state, this.contextMenuFacts(), {
      selectedHandIndexes,
    });
    if (!model) return null;
    return { model, screenX: position.screenX, screenY: position.screenY };
  }

  /**
   * Build the **whole-stack** context-menu request for a right-clicked board
   * card.
   *
   * The side and slot are resolved from the live board model at call time
   * ({@link boardSprites} / {@link boardCardSlotIndex}) and the stack's
   * membership from {@link findBoardStack}, so a cascade shift or a repaint can
   * never make the menu act on the wrong slot or on a single member of a stack
   * (RISE-0MWO84ESU0088F0P AC2). A card on the adversary's side offers no menu
   * — it is not player-controllable (AC3).
   *
   * @returns The request, or `null` when the pressed container is not a live
   *   player board card.
   */
  contextMenuForBoardCard(
    gameObject: Phaser.GameObjects.Container,
    position: ContextMenuPointerPosition,
  ): ContextMenuRequest | null {
    const entry = this.boardSprites.find((candidate) => candidate.sprite === gameObject);
    if (!entry || entry.side !== 'player') return null;
    const slotIndex = this.boardCardSlotIndex(gameObject);
    if (slotIndex === undefined) return null;
    if (this.findBoardStack('player', slotIndex).length === 0) return null;
    const model = buildBoardStackMenu(
      { side: 'player', slotIndex },
      this.state,
      this.contextMenuFacts(),
    );
    if (!model) return null;
    return { model, screenX: position.screenX, screenY: position.screenY };
  }

  /**
   * Repaint one board card's strength badge to a reduced value **in place**
   * (RISE-0MWBX02H2005S77V, parent AC3/AC5).
   *
   * Called by the duel choreography after each exchange to show a card's
   * **true** reduced strength without rebuilding the whole face: it finds the
   * rendered card's named badge group (`strength-badge-group-<cardId>`) and
   * updates only the badge circle's fill/stroke and the numeral text, so the
   * face does not flicker (AC3). It targets the card's live board sprite when
   * one is tracked in {@link boardSprites}, and otherwise the transient duel
   * sprite a decided face-off staged for it — the loser's detached board sprite
   * or its `createDisposalFlightGhost` ghost (RISE-0MWJNHO9O000C8C1 AC2) — so
   * the defender's visible badge counts down exactly like the attacker's. The
   * displayed value is derived through the one
   * shared {@link strengthBadgeRepaint} helper (`cardBadgeStrength` with the
   * implied reduction), so only reductions the rules really applied are shown —
   * the truthful-display constraint (AC2).
   *
   * Idempotent: it updates the existing badge objects in place rather than
   * creating new ones, so calling it repeatedly with the same value is a visual
   * no-op and never stacks duplicate badge layers (AC4).
   *
   * It is also the **entry** repaint: a face-off reveal paints each staged
   * card's badge back to its pre-resolution strength before the duel starts
   * (`TheRisingTurnController.presentArenaStep`, RISE-0MWNE4ZH3008AACX AC1),
   * because the settled repaint has already built the live sprite at its
   * post-attrition value. Every value it paints comes
   * from the resolution record's `strengthAfter` / row `strength`, so an entry
   * restore and an exchange repaint share one truthful path.
   *
   * Under reduced motion it does nothing: the face-off resolves on one tick and
   * the settled repaint already paints the final value (AC5).
   *
   * Presentation only: no rule, state or save data is read or written; the
   * `duelCardStrength` map is transient display state exposed to tests (AC6).
   *
   * @param cardId - the card whose badge changes.
   * @param side - which side's stack the card belongs to.
   * @param slotIndex - the slot the contested stack currently occupies.
   * @param newStrength - the reduced strength the exchange asks to display.
   */
  repaintCardStrength(
    cardId: string,
    side: BoardSide,
    slotIndex: number,
    newStrength: number,
  ): void {
    if (this.reducedMotion) return;

    const authored = side === 'player'
      ? this.rosterById.get(cardId)?.strength
      : this.adversaryById.get(cardId)?.strength;
    if (authored === undefined) return;

    const repaint = strengthBadgeRepaint(authored, newStrength);
    this.duelCardStrength.set(duelStrengthKey(side, slotIndex, cardId), repaint.displayed);

    const entry = this.boardSprites.find(
      (candidate) =>
        candidate.side === side
        && candidate.slotIndex === slotIndex
        && candidate.cardId === cardId,
    );
    const sprite = entry?.sprite ?? this.transientDuelSprites.get(`${side}:${cardId}`);
    if (!sprite) return;

    repaintStrengthBadgeOn(sprite, cardId, repaint.displayed, repaint.damaged);
  }

  /**
   * The mid-animation strength the duel has painted for a board card, or
   * `undefined` when it has not been repainted (RISE-0MWBX02H2005S77V, AC6).
   *
   * Test-only introspection: reads the transient `duelCardStrength` map so a
   * spec can assert the duel's per-card state without reaching into Phaser
   * display objects. Presentation only — never read by a rule.
   *
   * @param cardId - the card to look up.
   * @param side - which side's stack the card belongs to.
   * @param slotIndex - the slot the contested stack currently occupies.
   */
  getDuelCardStrength(
    cardId: string,
    side: BoardSide,
    slotIndex: number,
  ): number | undefined {
    return this.duelCardStrength.get(duelStrengthKey(side, slotIndex, cardId));
  }

  /**
   * Present a spirit hand card face-down by lazily adding the player's deck
   * back overlay over its painted face (RISE-0MVCFRD8I007Z1W3).
   *
   * Spirit faces are painted directly on the container (no face-down state),
   * so the drawn card is shown face-down during its flight by adding a
   * card-sized back image on top. The back is `deckBackKey('player')` — the
   * same green key the player's draw deck paints — so the card looks identical
   * in the hand and on its deck (RISE-0MVLFH6R6005P4AP AC2). The overlay is
   * named `card-back-overlay-<spiritId>` so unit/browser tests can locate it,
   * and it is removed by {@link showSpiritFace} at the reveal flip's midpoint.
   * A repaint (`refreshAll`) rebuilds the whole container, so a stale overlay
   * can never outlive its card.
   */
  showSpiritCardBack(container: Phaser.GameObjects.Container, spiritId: string): void {
    this.addCardBackOverlay(container, spiritId, 'player');
  }

  /**
   * Present an adversary card face-down with the adversary deck's card back
   * overlay (RISE-0MVN2IDVL002NA9C AC2).
   *
   * A board placement paints the adversary's **face** (the shared board is
   * public information), so the card played out of a face-down hand is shown
   * face-down during its flight by laying the same orange back the adversary
   * hand and draw deck paint (`deckBackKey('adversary')`) over it. The overlay
   * reuses the shared name `card-back-overlay-<cardId>`, so the existing
   * {@link showSpiritFace} removes it at the reveal flip's midpoint — in the
   * hand for a placement (RISE-0MWBX68GF0066W77), on landing for a discard —
   * one reveal mechanism for both sides. A repaint rebuilds the board, so a
   * stale overlay can never outlive its card.
   */
  showAdversaryCardBack(container: Phaser.GameObjects.Container, cardId: string): void {
    this.addCardBackOverlay(container, cardId, 'adversary');
  }

  /**
   * Present a card face-up again, removing the face-down overlay (the reveal
   * flip's midpoint swap — in the hand for a placement, on landing for a
   * discard).
   *
   * Side-agnostic: the overlay is keyed by card id, so this removes the
   * player's green back ({@link showSpiritCardBack}) and the adversary's orange
   * one ({@link showAdversaryCardBack}) alike.
   */
  showSpiritFace(container: Phaser.GameObjects.Container, spiritId: string): void {
    const overlay = container.getByName(`card-back-overlay-${spiritId}`);
    if (overlay) overlay.destroy();
  }

  /**
   * Add a card-sized face-down overlay in that side's deck-back texture.
   *
   * The single painting point for both sides' reveal idiom, so the overlay
   * name, sizing and lazy-add guard cannot drift between them.
   */
  private addCardBackOverlay(
    container: Phaser.GameObjects.Container,
    cardId: string,
    side: 'player' | 'adversary',
  ): void {
    if (container.getByName(`card-back-overlay-${cardId}`)) return;
    const back = this.scene.add.image(0, 0, deckBackKey(side));
    back.setDisplaySize(RISING_CARD_W, RISING_CARD_H);
    back.setName(`card-back-overlay-${cardId}`);
    container.add(back);
  }

  /**
   * Return the rendered display object for an adversary card in its hand, or
   * `undefined` when the adversary is not currently rendered there.
   *
   * Adversary-hand containers keep the `adversary-<id>` name in both modes
   * (face-down card back and revealed face), so the lookup works regardless
   * of the `adversaryFacesHidden` flag (RISE-0MVCFRD8I007Z1W3 AC3).
   */
  findAdversarySprite(
    adversaryId: string,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined {
    const name = `adversary-${adversaryId}`;
    return (
      this.adversaryHandView.getSprites() as Array<
        Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform
      >
    ).find((sprite) => sprite.name === name);
  }

  /**
   * Detach a board card from the tracked sprite set without destroying it
   * (RISE-0MVFSAUCT004YMMO AC4).
   *
   * Removes the card from {@link boardSprites} so a subsequent repaint
   * (`clearBoard` inside {@link rebuildBoard}) does **not** destroy it, and
   * returns the container for the caller (the turn controller) to keep
   * animating. A card detached this way is, once its animation is done,
   * destroyed by the caller — the renderer never re-tracks it.
   *
   * @returns the detached container, or `undefined` when the slot is empty on
   * that side.
   */
  detachBoardCard(
    side: BoardSide,
    slotIndex: number,
  ): Phaser.GameObjects.Container | undefined {
    let index = -1;
    for (let candidate = this.boardSprites.length - 1; candidate >= 0; candidate -= 1) {
      const entry = this.boardSprites[candidate];
      if (entry && entry.side === side && entry.slotIndex === slotIndex) {
        index = candidate;
        break;
      }
    }
    if (index < 0) return undefined;
    const [entry] = this.boardSprites.splice(index, 1);
    return entry?.sprite;
  }

  /**
   * Detach a board card by **card id**, without destroying it
   * (RISE-0MW3MIV5U0031FK9 AC1).
   *
   * The `instantFaceOff` disposal flight captures a losing stack's sprites
   * **before** the settled repaint, because that repaint removes the card and
   * would destroy its sprite. A disposal is recorded by card id (never by the
   * slot it occupied when the contest resolved — an immediate cascade can shift
   * the timeline between the record and its presentation), and a losing stack
   * fans several members into one slot, so a slot-based detach could hand back a
   * different member's face. This lookup removes the **named** card from
   * {@link boardSprites} so the repaint leaves it alone, and returns the
   * container for the caller to animate and destroy on landing.
   *
   * @returns the detached container, or `undefined` when that card is no longer
   * rendered — e.g. the played card was never painted on the board, or the
   * sprite is already gone. The caller then degrades to the settled repaint.
   */
  detachBoardCardById(
    side: BoardSide,
    cardId: string,
  ): Phaser.GameObjects.Container | undefined {
    const index = this.boardSprites.findIndex(
      (candidate) => candidate.side === side && candidate.cardId === cardId,
    );
    if (index < 0) return undefined;
    const [entry] = this.boardSprites.splice(index, 1);
    // A detached sprite is no longer in `boardSprites`, so track it for the
    // duel's mid-animation repaint (RISE-0MWJNHO9O000C8C1 AC2). The settled
    // repaint never destroys it (it is already out of the list), so the entry
    // stays valid for the beat that animates it.
    if (entry) {
      this.transientDuelSprites.set(`${entry.side}:${entry.cardId}`, entry.sprite);
    }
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

  /**
   * The shared timeline-row geometry (envelope, pitch, margins and centres).
   *
   * The turn controller consumes this instead of re-deriving the pitch from two
   * adjacent centres, so the placeholders, the painted cards and the drop cells
   * all follow one geometry helper (RISE-0MVWVW3J8003QBCX AC1).
   */
  boardRow(): RisingRowGeometry {
    return boardRowGeometry(this.layout.board, BOARD_SLOT_COUNT);
  }

  // ── Construction helpers ────────────────────────────────

  /**
   * Create the full-screen arena backdrop container (parent AC1/AC4).
   *
   * A single container at {@link RISING_ARENA_BACKDROP_DEPTH} holding the
   * backdrop image stretched to the live viewport. It starts hidden (`visible:
   * false`) so normal play shows the tableau; the animator reveals and fades it
   * for the duration of an arena presentation, when it is the highest tableau
   * element (below the arena rows at {@link RISING_ARENA_ROW_DEPTH}) and keeps
   * the rest of the board behind the obscured screen.
   */
  private createArenaBackdropContainer(layout: TheRisingLayout): Phaser.GameObjects.Container {
    ensureRisingArenaBackdrop(this.scene);
    const { width, height } = layout.viewport;
    const image = this.scene.add.image(0, 0, RISING_ARENA_BACKDROP_KEY).setOrigin(0, 0);
    image.setDisplaySize(width, height);
    const container = this.scene.add
      .container(0, 0, [image])
      .setDepth(RISING_ARENA_BACKDROP_DEPTH)
      .setVisible(false);
    return container;
  }

  /**
   * Reveal the arena stage: fade the backdrop in over the reveal fade
   * duration while it still starts hidden (RISE-0MWGQKRP9001R7PW, parent
   * AC1/AC3).
   *
   * The backdrop container is created hidden and below the contesting rows
   * ({@link RISING_ARENA_ROW_DEPTH}), so showing it obscures the whole
   * tableau — the rest of the board stays behind the screen for the duration
   * of the stage (AC3), while the lifted cards render above it. The animator's
   * `stageReveal` sequence starts with this tween and lifts the contesting
   * cards **in parallel**, so the reveal reads as one motion: the stage
   * appears while the cards rise into their rows (AC2).
   *
   * Under reduced motion the backdrop appears statically (constraint: no
   * travel; the static-path card placement is the reduced-motion item's job),
   * replacing the fade with an instant show so the info lands on one tick
   * (AC5 of the parent epic).
   *
   * Presentation only: no rule, balance, transcript, save/load or end-condition
   * change reads this method.
   *
   * @param onComplete Called once the fade-in has finished (or immediately
   *                   under reduced motion).
   */
  revealArenaBackdrop(onComplete?: () => void): void {
    this.arenaBackdrop.setVisible(true);
    if (this.reducedMotion) {
      // Static reveal: show the stage with no travel; the fade is replaced by
      // an instant show so the arena still presents (parent AC5).
      this.arenaBackdrop.setAlpha(1);
      onComplete?.();
      return;
    }
    this.arenaBackdrop.setAlpha(0);
    this.scene.tweens.add({
      targets: this.arenaBackdrop,
      alpha: 1,
      duration: RISING_ARENA_REVEAL_FADE_DURATION,
      ease: 'Sine.out',
      onComplete: () => {
        onComplete?.();
      },
    });
  }

  /**
   * Clear the arena stage: fade the backdrop out over the clear fade duration
   * and hide it, revealing the tableau (RISE-0MWGQM4OP00977W7, parent AC4).
   *
   * The animator's `stageClear` sequence starts with this tween while the
   * surviving cards fly back to their timeline slots **in parallel**, so the
   * stage leaves as the survivors land. Under reduced motion the backdrop is
   * hidden instantly (no travel), so the clear still lands on one tick.
   *
   * Presentation only: no rule, balance, transcript, save/load or end-condition
   * change reads this method.
   *
   * @param onComplete Called once the fade-out has finished (or immediately
   *                   under reduced motion).
   */
  hideArenaBackdrop(onComplete?: () => void): void {
    if (!this.arenaBackdrop.visible) {
      onComplete?.();
      return;
    }
    if (this.reducedMotion) {
      // Static clear: drop the stage with no travel so the tableau is revealed
      // on the same tick (parent AC4/AC5 of the reduced-motion sibling).
      this.arenaBackdrop.setAlpha(1);
      this.arenaBackdrop.setVisible(false);
      onComplete?.();
      return;
    }
    this.scene.tweens.add({
      targets: this.arenaBackdrop,
      alpha: 0,
      duration: RISING_ARENA_CLEAR_FADE_DURATION,
      ease: 'Sine.in',
      onComplete: () => {
        this.arenaBackdrop.setVisible(false);
        onComplete?.();
      },
    });
  }

  /**
   * Build, name, parent and wire the End turn button
   * (RISE-0MXN5P81T0097O33 AC1/AC2/AC5).
   *
   * Centred on the resolved `endTurn.center` anchor — directly above the
   * player's discard pile (producer review 2026-12-28) — built through the
   * shared `createActionButton` helper and added to the scene's HUD container.
   * The press callback refuses while disabled and otherwise delegates to the
   * scene-supplied handler.
   */
  private createEndTurnButton(anchor: { x: number; y: number }): void {
    const width = RISING_END_TURN_BUTTON_WIDTH;
    const height = RISING_END_TURN_BUTTON_HEIGHT;
    const button = createActionButton(
      this.scene,
      anchor.x - width / 2,
      anchor.y - height / 2,
      width,
      RISING_END_TURN_BUTTON_LABEL,
      () => {
        if (!this.endTurnEnabled) return;
        this.endTurnPressHandler?.();
      },
      { height },
    );
    button.setName(RISING_END_TURN_BUTTON_NAME);
    this.endTurnButton = button;

    // Parent into the scene's HUD container so the button shares the HUD
    // layer and is torn down with the renderer.
    const hudContainer = (
      this.scene as unknown as {
        hudContainer?: Phaser.GameObjects.Container;
      }
    ).hudContainer;
    if (hudContainer) {
      try {
        hudContainer.add(button);
      } catch {
        // Headless / asset-less scenes may not expose a HUD container.
      }
    }

    // Accessible name + hover tooltip (AC5), attached to the background so the
    // hint tracks the button's hit area.
    const background = button.list?.[0] as Phaser.GameObjects.Rectangle | undefined;
    if (background) {
      attachHudTooltipZone(
        this.scene,
        background,
        RISING_END_TURN_BUTTON_LABEL,
        () => RISING_END_TURN_BUTTON_TOOLTIP,
        { tapToggle: false, alreadyInteractive: true },
      );
    }

    // Start dimmed and non-interactive until the scene's first gate refresh.
    this.setEndTurnEnabled(false);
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
    options: { reorderEnabled?: boolean } = {},
  ): HandView {
    const reorderEnabled = options.reorderEnabled ?? false;
    return new HandView(this.scene, {
      baseX: band.center.x,
      baseY: band.center.y,
      centerX: band.center.x,
      spacing: RISING_CARD_W + RISING_CARD_GAP,
      cardWidth: RISING_CARD_W,
      cardHeight: RISING_CARD_H,
      maxWidth: band.maxWidth,
      // The game's hand is a flat row: cards are never tilted by the game's
      // own rendering, so the engine's fan tilt (default `maxRotationDegrees`
      // 25°) must be turned off. Otherwise the reorder commit tween tilts the
      // row relative to its resting flat shape — and the next `setCards`
      // rebuild (e.g. drawing a card) snaps it flat again, breaking the hand's
      // shape mid-game (RISE-0MWCPEVTM005I20B audit).
      maxRotationDegrees: 0,
      showLabels: false,
      clickEnabled: false,
      selectionEnabled: false,
      reducedMotion: this._reducedMotion,
      // Reorder is opt-in per row: only the player's hand adopts it, so the
      // adversary hand — built by this same factory — stays un-reorderable
      // (RISE-0MWCQA5VB003H029 AC5).
      reorderEnabled,
      soundManager: reorderEnabled ? this.soundManager : null,
      renderCard,
    });
  }

  /**
   * Paint one player hand card, branching on the card kind.
   *
   * A composed hand holds spirit ids and moment ids in one array; a moment
   * paints through {@link renderMomentFace} (never as a figure face), every
   * other id through {@link renderSpiritFace} (RISE-0MWR1A414003RSF3 AC3).
   */
  private renderHandCard(zone: 'hand' | 'board', card: Card): Phaser.GameObjects.Container {
    const entity = card as unknown as Spirit | MomentCard;
    if (isMomentId(entity.id)) {
      const moment = findMomentById(entity.id);
      if (moment) return this.renderMomentFace(zone, moment);
    }
    return this.renderSpiritFace(zone, entity as Spirit);
  }

  /**
   * Paint one adversary hand card, honouring the hidden-hand mode.
   *
   * A moment in a face-down adversary hand paints the same deck back a figure
   * would (it must give nothing away), and a face-up hand paints it through
   * {@link renderMomentFace} — the moment twin of the figure treatment
   * (RISE-0MWR1A414003RSF3 AC3).
   */
  private renderAdversaryHandCard(card: Card): Phaser.GameObjects.Container {
    const entity = card as unknown as Adversary | MomentCard;
    if (this._adversaryFacesHidden) {
      return isMomentId(entity.id)
        ? this.renderMomentCardBack(entity.id)
        : this.renderAdversaryCardBack(entity as Adversary);
    }
    if (isMomentId(entity.id)) {
      const moment = findMomentById(entity.id);
      if (moment) return this.renderMomentFace('hand', moment);
    }
    return this.renderAdversaryFace(entity as Adversary);
  }

  /**
   * Paint a hidden moment card back (the adversary's face-down hand).
   *
   * A moment has no portrait, so its face-down treatment is the adversary deck
   * back a hidden figure shows, named after the moment id so the row's sprite
   * lookup keeps working (RISE-0MWR1A414003RSF3 AC3).
   */
  private renderMomentCardBack(momentId: string): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(momentCardBackName(momentId));
    container.setInteractive(
      new Phaser.Geom.Rectangle(-RISING_CARD_W / 2, -RISING_CARD_H / 2, RISING_CARD_W, RISING_CARD_H),
      Phaser.Geom.Rectangle.Contains,
    );
    const back = this.scene.add.image(0, 0, deckBackKey('adversary'));
    back.setDisplaySize(RISING_CARD_W, RISING_CARD_H);
    back.setOrigin(0.5);
    back.setName(`adversary-card-back-${momentId}`);
    container.add(back);
    return container;
  }

  /**
   * Paint a spirit card face as a self-contained container.
   *
   * The face is built from the shared {@link CARD_*_REGION} metrics, in order:
   * the era timeline strip, the dedicated portrait art region, the name and the
   * (enlarged) dates. The description (`summary`) moved to the card tooltip
   * (RISE-0MVN2CN56000P3BO), and `Strength N` is gone — strength now lives in
   * the badge. The container is positioned by `HandView` (hand) or by the board
   * slot placement (board), so its children use card-centre-relative
   * coordinates and no absolute screen positions are used.
   *
   * The container is interactive across the **whole face**
   * ({@link risingCardFaceRect}) because the hand gestures — click-to-select,
   * drag-to-board, drag-to-discard — run on Phaser's hit test, and the same
   * rectangle is what the card tooltip tests the pointer against, so hovering
   * the art, a text band, the badge or the border all read as "over this
   * card".
   */
  private renderSpiritFace(
    zone: 'hand' | 'board',
    spirit: Spirit,
    surfacing: FaceSurfacingOptions = {},
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(cardFaceName(zone, spirit.id));

    container.setInteractive(
      new Phaser.Geom.Rectangle(-RISING_CARD_W / 2, -RISING_CARD_H / 2, RISING_CARD_W, RISING_CARD_H),
      Phaser.Geom.Rectangle.Contains,
    );

    const bg = this.scene.add.rectangle(0, 0, RISING_CARD_W, RISING_CARD_H, RISING_SPIRIT_BG);
    bg.setStrokeStyle(2, 0x3b455c);
    bg.setName(`card-face-bg-${spirit.id}`);
    container.add(bg);

    container.add(this.createEraBand(spirit.id, spirit.eraId, 'spirit'));
    container.add(this.createPortrait(spirit.id, 'spirit'));
    container.add(
      this.createFaceText(
        `card-name-${spirit.id}`,
        CARD_NAME_REGION,
        spirit.name,
        CARD_NAME_FONT_SIZE,
        '#f2ecd9',
        true,
        CARD_NAME_MAX_LINES,
      ),
    );
    container.add(
      this.createFaceText(
        `card-dates-${spirit.id}`,
        CARD_DATES_REGION,
        spirit.dateRange.label,
        CARD_DATES_FONT_SIZE,
        '#9fb0c8',
        false,
        CARD_DATES_MAX_LINES,
      ),
    );
    container.add(this.createStrengthBadge(spirit.strength, spirit.id, surfacing));
    const momentBonus = this.createMomentBubble(spirit.id, surfacing.momentBonus);
    if (momentBonus) container.add(momentBonus);

    this.attachCardTooltip(container, () =>
      this.cardTooltipText(
        spirit,
        surfacing.stackSummary,
        surfacing.strengthReduction,
        surfacing.momentId,
      ),
    );

    return container;
  }

  /**
   * Paint an adversary card back as a self-contained container.
   *
   * Paints `deckBackKey('adversary')` — the same orange key the adversary draw
   * pile uses — fitted to the exact card size, so every adversary-hand slot
   * shows the back of the deck it was dealt from (RISE-0MVLFH6R6005P4AP AC1)
   * and a card never changes colour between deck and hand. No face text (name /
   * dates / summary / strength) is painted, so a player cannot read the
   * adversary's hand. The container keeps the `adversary-<id>` name and the
   * same interactive rectangle as the face, so the draw-animation item's
   * planned `findAdversarySprite` lookup (RISE-0MVCFRD8I007Z1W3) keeps working.
   *
   * A card **back** carries no tooltip (`attachCardTooltip` is never called
   * here): a back hides information by design, so a tooltip would leak it.
   * The whole-face tooltip trigger therefore applies to spirit and adversary
   * *faces* only (RISE-0MVRM9RQA00247DK).
   */
  private renderAdversaryCardBack(adversary: Adversary): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(`adversary-${adversary.id}`);

    container.setInteractive(
      new Phaser.Geom.Rectangle(-RISING_CARD_W / 2, -RISING_CARD_H / 2, RISING_CARD_W, RISING_CARD_H),
      Phaser.Geom.Rectangle.Contains,
    );

    const back = this.scene.add.image(0, 0, deckBackKey('adversary'));
    back.setDisplaySize(RISING_CARD_W, RISING_CARD_H);
    back.setOrigin(0.5);
    back.setName(`adversary-card-back-${adversary.id}`);
    container.add(back);

    return container;
  }

  /**
   * Paint an adversary card face as a self-contained container.
   *
   * The adversary face shares the spirit face's exact layout metrics, the
   * same strength-badge geometry and colour mapping and the same tooltip, but
   * uses the hostile crimson palette so the player can tell the growing
   * threat apart from their own spirits at a glance. `Strength N` text is
   * gone and the description lives in the tooltip, which — like the spirit
   * face — triggers from anywhere on the face rectangle.
   */
  private renderAdversaryFace(
    adversary: Adversary,
    surfacing: FaceSurfacingOptions = {},
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(`adversary-${adversary.id}`);

    container.setInteractive(
      new Phaser.Geom.Rectangle(-RISING_CARD_W / 2, -RISING_CARD_H / 2, RISING_CARD_W, RISING_CARD_H),
      Phaser.Geom.Rectangle.Contains,
    );

    const bg = this.scene.add.rectangle(0, 0, RISING_CARD_W, RISING_CARD_H, RISING_ADVERSARY_BG);
    bg.setStrokeStyle(2, RISING_ADVERSARY_BORDER);
    bg.setName(`card-face-bg-${adversary.id}`);
    container.add(bg);

    container.add(this.createEraBand(adversary.id, adversary.eraId, 'adversary'));
    container.add(this.createPortrait(adversary.id, 'adversary'));
    container.add(
      this.createFaceText(
        `card-name-${adversary.id}`,
        CARD_NAME_REGION,
        adversary.name,
        CARD_NAME_FONT_SIZE,
        '#f2d9d9',
        true,
        CARD_NAME_MAX_LINES,
      ),
    );
    container.add(
      this.createFaceText(
        `card-dates-${adversary.id}`,
        CARD_DATES_REGION,
        adversary.dateRange.label,
        CARD_DATES_FONT_SIZE,
        '#c8a0a0',
        false,
        CARD_DATES_MAX_LINES,
      ),
    );
    container.add(this.createStrengthBadge(adversary.strength, adversary.id, surfacing));
    const momentBonus = this.createMomentBubble(adversary.id, surfacing.momentBonus);
    if (momentBonus) container.add(momentBonus);

    this.attachCardTooltip(container, () =>
      this.cardTooltipText(
        adversary,
        surfacing.stackSummary,
        surfacing.strengthReduction,
        surfacing.momentId,
      ),
    );

    return container;
  }

  /**
   * Paint the adjacent moment bonus icon a board figure carries when the slot's
   * moment contributes to it (RISE-0MX2DW63R0026YEP; the per-face bubble first
   * shipped as RISE-0MXN08L9B000GJVM).
   *
   * The icon sits directly below the main strength badge in the free top-left
   * stamp column (geometry in `momentBubbleCentre`) and shows the **signed
   * value the moment contributes to this specific character**, supplied by the
   * rules-layer aura read ({@link slotMomentContributionForFigure}) — the same
   * source the resolved strength uses. It renders through `momentBubbleLabel`
   * (delegating to the shared `formatSignedMomentValue`), so the icon, the
   * moment card text and the tooltip can never disagree. The main badge
   * deliberately keeps its own value (`cardBadgeStrength`: authored −
   * attrition reduction); the bonus is additive and adjacent, never folded in.
   *
   * Returns `null` when no moment contributes to the figure (no bonus), so a
   * figure the slot's moment does not affect paints no icon at all. The icon
   * lives in its own `moment-bubble-group-<cardId>` group — a sibling of the
   * strength-badge group, never a child of it — so the mid-duel in-place
   * `repaintStrengthBadgeOn` never touches it. It is rebuilt with the face on
   * every board repaint (`clearBoard` destroys the face and its children), so
   * no stale or duplicated icon survives a repaint. The indexed
   * `momentBubbleCentre` helper is ready for a future multi-moment model; the
   * shipped one-moment-per-slot cap paints at most one icon per face.
   */
  private createMomentBubble(
    cardId: string,
    momentBonus: number | undefined,
  ): Phaser.GameObjects.Container | null {
    if (momentBonus === undefined || momentBonus === 0) return null;
    const names = momentBubbleNames(cardId);
    const group = this.scene.add.container(0, 0, []);
    group.setName(names.group);

    const centre = toCardRelative(momentBubbleCentre(0));
    // The moment palette (deep violet fill, violet-brown stroke, pale numeral)
    // keeps the bonus icon visually distinct from the strength badge's green /
    // amber / crimson fill, so it never reads as authored strength.
    const circle = this.scene.add.circle(
      centre.x,
      centre.y,
      MOMENT_BUBBLE_RADIUS,
      RISING_MOMENT_BG,
    );
    circle.setStrokeStyle(1.5, RISING_MOMENT_BORDER, 1);
    circle.setName(names.circle);

    const numeral = this.scene.add
      .text(centre.x, centre.y, momentBubbleLabel(momentBonus), {
        fontSize: `${MOMENT_BUBBLE_FONT_SIZE}px`,
        fontStyle: 'bold',
        color: '#efe6f7',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    numeral.setName(names.numeral);

    group.add([circle, numeral]);
    return group;
  }

  /**
   * Paint a moment card face as a self-contained container
   * (`RISE-0MWJ74HD700475S1`).
   *
   * A moment is the second card type (see `docs/key-moments-design.md`). Its
   * face mirrors {@link renderSpiritFace} through the shared
   * {@link TheRisingCardFace} metrics, but it has **no dates band**: a moment is
   * an event, not a lifespan, so the moment text (with its signed value written
   * into it) occupies the band a figure spends on dates. The participant art
   * region shows one portrait for a single-person moment and two side-by-side
   * portraits for a two-person moment — spirit left with `+N`, adversary right
   * with `−N` — and the top-left badge carries the moment's signed value, all
   * from the one formatting helper so badge, text and tooltip can never
   * disagree.
   *
   * The container is interactive across the whole face and carries the moment
   * tooltip ({@link momentTooltipText}). It is named through
   * {@link cardFaceName} — the same one naming function the hand lookup
   * (`findSpiritSprite`) uses — so a moment painted into a hand is always
   * findable there (RISE-0MWT53JRE0080EAK AC3). Public so the deck-plumbing
   * slice (RISE-0MWJ74HWP002J54C) can draw the moments it deals; until then the
   * render path is exercised by the renderer-free unit suites.
   */
  renderMomentFace(
    zone: 'hand' | 'board',
    moment: MomentCard,
    surfacing: FaceSurfacingOptions = {},
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(cardFaceName(zone, moment.id));

    container.setInteractive(
      new Phaser.Geom.Rectangle(-RISING_CARD_W / 2, -RISING_CARD_H / 2, RISING_CARD_W, RISING_CARD_H),
      Phaser.Geom.Rectangle.Contains,
    );

    const bg = this.scene.add.rectangle(0, 0, RISING_CARD_W, RISING_CARD_H, RISING_MOMENT_BG);
    bg.setStrokeStyle(2, RISING_MOMENT_BORDER);
    bg.setName(`card-face-bg-${moment.id}`);
    container.add(bg);

    for (const object of this.createMomentParticipantArt(moment)) {
      container.add(object);
    }

    container.add(
      this.createFaceText(
        `card-name-${moment.id}`,
        CARD_NAME_REGION,
        moment.title,
        CARD_NAME_FONT_SIZE,
        '#efe6f7',
        true,
        CARD_NAME_MAX_LINES,
      ),
    );
    container.add(
      this.createFaceText(
        `moment-text-${moment.id}`,
        CARD_MOMENT_TEXT_REGION,
        momentFaceText(moment),
        CARD_MOMENT_TEXT_FONT_SIZE,
        '#c4b6d6',
        false,
        CARD_MOMENT_TEXT_MAX_LINES,
      ),
    );
    container.add(this.createMomentValueBadge(moment, surfacing));

    this.attachCardTooltip(container, () => this.momentTooltipText(moment));

    return container;
  }

  /**
   * Paint a moment's participant portrait(s) in the shared art region(s).
   *
   * One participant fills {@link CARD_MOMENT_SINGLE_ART_REGION}; a two-person
   * moment paints both participants side by side in
   * {@link CARD_MOMENT_DUAL_ART_REGIONS}, ordered spirit-left and
   * adversary-right (`RISE-0MWJ74HD700475S1` AC4); each portrait's label
   * carries the signed value the card's own side applies to that participant
   * (`RISE-0MXSTT9P7006MGNO` AC1), so the polarity fork reads on the face. Every participant resolves through the
   * portrait manifest by figure id ({@link momentParticipantPortraits}); an
   * unmapped id paints the neutral placeholder rather than a missing texture.
   */
  private createMomentParticipantArt(moment: MomentCard): Phaser.GameObjects.GameObject[] {
    const portraits = momentParticipantPortraits(moment.figures);
    const ordered = portraits
      .map((portrait) => ({ portrait, side: figureSideById(portrait.cardId) }))
      .sort((a, b) => sideRank(a.side) - sideRank(b.side));

    const regions = momentParticipantArtRegions(ordered.length);
    const objects: Phaser.GameObjects.GameObject[] = [];
    ordered.forEach((participant, index) => {
      const region = regions[Math.min(index, regions.length - 1)];
      objects.push(this.createMomentPortrait(region, participant.portrait));
      if (ordered.length >= 2 && participant.side) {
        const anchor = toCardRelative(momentSideValueAnchor(region));
        const label = this.scene.add
          .text(
            anchor.x,
            anchor.y,
            momentParticipantValueLabel(moment, participant.side),
            {
              fontSize: `${MOMENT_SIDE_VALUE_FONT_SIZE}px`,
              fontStyle: 'bold',
              color: participant.side === 'spirit' ? '#bfe8c6' : '#f0b8b8',
              fontFamily: FONT_FAMILY,
            },
          )
          .setOrigin(0.5, 1);
        label.setName(`moment-side-value-${moment.id}-${participant.side}`);
        objects.push(label);
      }
    });
    return objects;
  }

  /**
   * Paint one moment participant's portrait fit-inside a region.
   *
   * Mirrors {@link createPortrait} but takes the region explicitly, because the
   * two-person split uses a smaller region than the figure art region. A
   * resolved portrait or emblem loads under its per-card texture key; before the
   * loading slice preloads it (or in an asset-less run) a neutral placeholder
   * fills the same region.
   */
  private createMomentPortrait(
    region: { x: number; y: number; width: number; height: number },
    portrait: { cardId: string; textureKey: string | undefined },
  ): Phaser.GameObjects.GameObject {
    const centre = toCardRelative(regionCentre(region));
    if (portrait.textureKey && this.scene.textures.exists(portrait.textureKey)) {
      const image = this.scene.add.image(centre.x, centre.y, portrait.textureKey);
      const frame = this.scene.textures.get(portrait.textureKey).get();
      image.setScale(fitScaleWithinRegion(region, frame.width, frame.height));
      image.setName(`moment-portrait-${portrait.cardId}`);
      return image;
    }

    const placeholder = this.scene.add.rectangle(
      centre.x,
      centre.y,
      region.width,
      region.height,
      0x2a3242,
    );
    placeholder.setStrokeStyle(1, 0x4a5570);
    placeholder.setName(`moment-portrait-${portrait.cardId}`);
    return placeholder;
  }

  /**
   * Paint a moment's top-left value badge.
   *
   * Reuses the figure strength badge's exact centre, radius, palette and numeral
   * font so the two card types share one top-left stamp idiom. The label comes
   * from {@link momentBadgeLabel}: `+N` for a positive-only single-person moment
   * and `±N` for a two-person moment whose fork reads on the two portrait sides.
   * Named `moment-value-badge-<id>` / `moment-value-numeral-<id>` so tests can
   * locate them.
   */
  private createMomentValueBadge(
    moment: MomentCard,
    surfacing: FaceSurfacingOptions = {},
  ): Phaser.GameObjects.Container {
    const group = this.scene.add.container(0, 0, []);
    group.setName(`moment-value-badge-group-${moment.id}`);
    if (surfacing.hideStrength) return group;

    const colour = BADGE_COLOURS[badgeStrengthValue(moment.value)];
    const numeralColour = BADGE_NUMERAL_COLOURS[badgeStrengthValue(moment.value)];
    const centre = toCardRelative(BADGE_CENTRE);

    const badge = this.scene.add.circle(centre.x, centre.y, BADGE_RADIUS, colour);
    badge.setStrokeStyle(1.5, 0xf2ecd9, 0.85);
    badge.setName(`moment-value-badge-${moment.id}`);

    const numeral = this.scene.add
      .text(centre.x, centre.y, momentBadgeLabel(moment), {
        fontSize: `${BADGE_NUMERAL_FONT_SIZE}px`,
        fontStyle: 'bold',
        color: numeralColour,
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    numeral.setName(`moment-value-numeral-${moment.id}`);

    group.add([badge, numeral]);
    return group;
  }

  /**
   * Compose the moment card tooltip text.
   *
   * The renderer-free {@link momentTooltipContent} composes the three fields the
   * key-moments design deferred — the full historical text, the figures involved
   * and the polarity rule — width-wrapped inside the shared tooltip budget. This
   * method only resolves the participant display names from the shared figure
   * namespace.
   */
  private momentTooltipText(moment: MomentCard): string {
    const names = moment.figures.map((figureId) => figureNameById(figureId));
    return momentTooltipContent(momentTooltipSource(moment, names));
  }

  /**
   * Paint the era timeline strip from the shared accent region.
   *
   * The strip is one consistent track and divider set on every face of both
   * sides ({@link RISING_ERA_BAND}), divided into one position per era
   * ({@link ERA_BAND_SEGMENT_COUNT}) with this card's own era position shaded
   * by the era block — resolved from the card's own `eraId`, so a spirit and
   * an adversary of the same era shade the same place and a face-off reads as
   * same-era vs same-era at a glance. The block's colour is the side's Irish
   * tricolour anchor ({@link eraBandMarker}): green for spirits, orange for
   * adversaries, so a card's ownership also reads from the highlight. An
   * unknown or absent era id paints the track and dividers only (never an
   * unpainted band).
   *
   * The container is named `card-accent-<id>` (its parts
   * `card-era-track-<id>`, `card-era-divider-<id>-<n>` and
   * `card-era-marker-<id>`) so tests can locate them, and it is positioned
   * from {@link CARD_ACCENT_REGION}, which starts clear of the top-left
   * strength badge so all seven positions stay visible
   * (RISE-0MVPX79RN004Y01L).
   */
  private createEraBand(
    cardId: string,
    eraId: string | undefined,
    side: EraCardSide,
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(0, 0);
    container.setName(`card-accent-${cardId}`);

    const centre = toCardRelative(regionCentre(CARD_ACCENT_REGION));
    const { width, height } = CARD_ACCENT_REGION;
    const left = centre.x - width / 2;

    const track = this.scene.add.rectangle(
      centre.x,
      centre.y,
      width,
      height,
      RISING_ERA_BAND.track,
    );
    track.setName(`card-era-track-${cardId}`);
    container.add(track);

    for (let index = 1; index < ERA_BAND_SEGMENT_COUNT; index += 1) {
      const divider = this.scene.add.rectangle(
        left + (width * index) / ERA_BAND_SEGMENT_COUNT,
        centre.y,
        ERA_BAND_DIVIDER_WIDTH,
        height,
        RISING_ERA_BAND.divider,
      );
      divider.setName(`card-era-divider-${cardId}-${index}`);
      container.add(divider);
    }

    const position = eraBandPosition(eraId);
    if (position) {
      const blockWidth = width * position.width;
      const marker = this.scene.add.rectangle(
        left + width * position.left + blockWidth / 2,
        centre.y,
        blockWidth,
        height,
        eraBandMarker(side),
      );
      marker.setName(`card-era-marker-${cardId}`);
      container.add(marker);
    }

    return container;
  }

  /**
   * Paint the card's portrait in the shared art region.
   *
   * When the per-card portrait texture has been preloaded (`portrait-<id>`) the
   * image is scaled fit-inside the shared art region, preserving its 140:190
   * portrait aspect ratio without cropping or stretching. Before the loading
   * slice preloads the textures (or in an asset-less run) a neutral placeholder
   * fills the same region, so a face never paints Phaser's `__MISSING` texture.
   */
  private createPortrait(
    cardId: string,
    side: 'spirit' | 'adversary',
  ): Phaser.GameObjects.GameObject {
    const centre = toCardRelative(regionCentre(CARD_ART_REGION));
    const textureKey = portraitTextureKey(cardId, side);

    if (this.scene.textures.exists(textureKey)) {
      const image = this.scene.add.image(centre.x, centre.y, textureKey);
      const frame = this.scene.textures.get(textureKey).get();
      image.setScale(artFitScale(frame.width, frame.height));
      image.setName(`card-portrait-${cardId}`);
      return image;
    }

    const placeholder = this.scene.add.rectangle(
      centre.x,
      centre.y,
      CARD_ART_REGION.width,
      CARD_ART_REGION.height,
      0x2a3242,
    );
    placeholder.setStrokeStyle(1, 0x4a5570);
    placeholder.setName(`card-portrait-${cardId}`);
    return placeholder;
  }

  /**
   * Paint a reflowed text band from a shared region.
   *
   * The text is top-centre anchored inside its region and wraps to the region
   * width, so the name, dates and summary never spill into the art region or
   * off the card.
   */
  private createFaceText(
    name: string,
    region: { x: number; y: number; width: number },
    text: string,
    fontSize: number,
    colour: string,
    bold: boolean,
    maxLines: number,
  ): Phaser.GameObjects.Text {
    const label = this.scene.add
      .text(0, region.y - RISING_CARD_H / 2, text, {
        fontSize: `${fontSize}px`,
        fontStyle: bold ? 'bold' : 'normal',
        color: colour,
        fontFamily: FONT_FAMILY,
        align: 'center',
        wordWrap: { width: region.width },
        maxLines,
      })
      .setOrigin(0.5, 0);
    label.setName(name);
    return label;
  }

  /**
   * Compose the card tooltip text for a spirit or adversary card.
   *
   * The description vacated the face (RISE-0MVN2CN56000P3BO) and is shown
   * here next to every other fact about the card: name, dates, era, strength.
   * The portrait's **attribution block** is appended from the manifest
   * (RISE-0MVN32I6U009KUQU), so the credit a player reads is always the record
   * in `src/data/portraits.json` — re-sourcing a portrait needs no code change.
   * A sourced portrait ends the block with its archive record URL; an in-house
   * emblem ends it with an explicit "original artwork, no external source"
   * statement rather than a repository link (producer review, 2026-10-27).
   * The composition is renderer-free ({@link cardTooltipContent}) so its
   * wrapping is unit-tested without Phaser; this method only resolves the era
   * title and the manifest entry and feeds them in.
   *
   * A board card that sits in a **stack** additionally carries the compact
   * stack summary block ({@link stackSummaryLines}): the members' names and
   * individual strengths, the summed total and the representative year
   * (RISE-0MVSRUEZ0009O4QG, parent AC5). The total is the one the rules/state
   * accessors supplied — never re-derived here.
   *
   * A board card on a **moment-bearing slot** additionally carries the moment's
   * full details ({@link attachedMomentLines}): its title, figures, value,
   * historical text and polarity rule, so a player can read what the slot's
   * moment does without leaving the board (RISE-0MWTXTO86004BKXJ).
   */
  private cardTooltipText(
    card: Spirit | Adversary,
    stackSummary?: CardStackSummary,
    strengthReduction?: number,
    momentId?: string,
  ): string {
    const eraTitle = this.eraTitleById.get(card.eraId) ?? card.eraId;
    const side: PortraitSide = 'testimonies' in card ? 'spirit' : 'adversary';
    const attribution = portraitAttribution(card.id, side);
    return cardTooltipContent(
      'testimonies' in card
        ? spiritTooltipSource(card, eraTitle, strengthReduction)
        : adversaryTooltipSource(card, eraTitle, strengthReduction),
      attribution?.lines ?? [],
      stackSummaryLines(stackSummary),
      this.attachedMomentTooltipLines(momentId),
    );
  }

  /**
   * Resolve the logical tooltip lines for the moment bound to a board card's
   * slot.
   *
   * The renderer-free {@link attachedMomentLines} composes the block; this method
   * only resolves the moment from its id and its participants' display names.
   * An absent or unknown id yields `[]`, leaving a card on a moment-less slot's
   * tooltip byte-identical.
   */
  private attachedMomentTooltipLines(momentId: string | undefined): readonly string[] {
    if (!momentId) return [];
    const moment = findMomentById(momentId);
    if (!moment) return [];
    const names = moment.figures.map((figureId) => figureNameById(figureId));
    return attachedMomentLines(momentTooltipSource(moment, names));
  }

  /**
   * Attach the shared card tooltip to an interactive card container.
   *
   * Pointer devices: the tooltip appears once the pointer has rested on the
   * **same** face for the configured hover dwell (1 s), and hides on leaving
   * the card — sweeping the pointer across a fan of faces therefore never
   * flashes tooltip text (RISE-0MWNEACUU009KOTH). Touch: a finger held down on
   * the card earns the shorter touch dwell (0.5 s) and a release dismisses it
   * (Phaser reports a finger release as `wasTouch`), while a tap still settles
   * as a play without flashing a second surface. Content is rebuilt lazily per
   * event so it always reflects the live card.
   *
   * The trigger is the **scene pointer** tested against {@link risingCardFaceRect}
   * in the card's own coordinate space, not the container's `pointerover`:
   * Phaser's hit test only reports the *top-most* object under the pointer
   * (`InputPlugin.topOnly`), so any interactive object created after the card —
   * the tiled `board-slot-<n>` drop zones, the draw/discard zones, a card-back
   * overlay — silently shrank the trigger region to whatever part of the face
   * the occluder did not cover (RISE-0MVRM9RQA00247DK). A `setInteractive` call
   * also only *queues* a container for hit testing, so the first pointer event
   * after a repaint was dropped. A geometric test has neither failure mode: the
   * region is the declared whole face, on the hand and on the board, and it
   * competes with no gesture (it consumes no pointer event).
   *
   * Consumes the scene's shared {@link TooltipManager} (DOM overlay) — never
   * a second tooltip mechanism — and silently no-ops when the scene has not
   * created one (e.g. replay mode).
   */
  private attachCardTooltip(
    container: Phaser.GameObjects.Container,
    buildContent: () => string,
  ): void {
    if (!this.tooltipManager()) return;

    this.cardTooltipCards.push({ container, buildContent });

    // A repaint destroys the old container: drop its registration so the
    // router never tests a dead face, and hide if it was the one showing.
    container.once('destroy', () => {
      this.cardTooltipCards = this.cardTooltipCards.filter(
        (entry) => entry.container !== container,
      );
      if (this.raisedCard?.entry.container === container) this.raisedCard = undefined;
      if (this.cardTooltipDwell.face === container) this.hideCardTooltip();
    });

    this.wireCardTooltipPointer();
  }

  /**
   * Wire the scene pointer to {@link syncCardTooltip}, once per renderer.
   *
   * Pointer movement drives the hover path; press/release drive the touch
   * press-and-hold path (Phaser reports a finger release as `wasTouch`, and a
   * mouse release therefore leaves the tooltip up while the pointer still
   * rests on the card). `gameout` dismisses the tooltip when the pointer leaves
   * the canvas entirely, so no stale overlay survives. The game's `BLUR` and
   * `HIDDEN` events drop it when the window loses focus or the tab is
   * backgrounded — no pointer path runs then, so without them a raised card
   * could survive the player looking away (AC3).
   *
   * The scene's per-frame `UPDATE` is wired too, to
   * {@link onCardTooltipTick}: a raise must never depend on a pointer event
   * being delivered. Phaser keeps tracking the pointer while the scene's input
   * plugin is switched off (an overlay, a drag or a gated beat owns input), so
   * a real mouse move can leave the card raised with no `POINTER_MOVE` for the
   * router to act on — the raised card would then survive until a board
   * interaction repainted it (RISE-0MW6M69LE004Z0QG AC1/AC3).
   */
  private wireCardTooltipPointer(): void {
    if (this.cardTooltipPointerWired) return;
    const input = this.scene.input;
    if (!input) return;
    this.cardTooltipPointerWired = true;
    input.on(Phaser.Input.Events.POINTER_MOVE, this.onCardTooltipPointerMove, this);
    input.on(Phaser.Input.Events.POINTER_DOWN, this.onCardTooltipPointerDown, this);
    input.on(Phaser.Input.Events.POINTER_UP, this.onCardTooltipPointerUp, this);
    input.on(Phaser.Input.Events.GAME_OUT, this.onCardTooltipPointerLeave, this);
    this.scene.events.on(Phaser.Scenes.Events.UPDATE, this.onCardTooltipTick, this);
    const gameEvents = this.scene.game?.events;
    gameEvents?.on(Phaser.Core.Events.BLUR, this.onCardTooltipPointerLeave, this);
    gameEvents?.on(Phaser.Core.Events.HIDDEN, this.onCardTooltipPointerLeave, this);
  }

  /** Detach the card-tooltip pointer wiring (scene teardown). */
  private unwireCardTooltipPointer(): void {
    if (!this.cardTooltipPointerWired) return;
    this.cardTooltipPointerWired = false;
    const input = this.scene.input;
    const gameEvents = this.scene.game?.events;
    gameEvents?.off(Phaser.Core.Events.BLUR, this.onCardTooltipPointerLeave, this);
    gameEvents?.off(Phaser.Core.Events.HIDDEN, this.onCardTooltipPointerLeave, this);
    this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.onCardTooltipTick, this);
    if (!input) return;
    input.off(Phaser.Input.Events.POINTER_MOVE, this.onCardTooltipPointerMove, this);
    input.off(Phaser.Input.Events.POINTER_DOWN, this.onCardTooltipPointerDown, this);
    input.off(Phaser.Input.Events.POINTER_UP, this.onCardTooltipPointerUp, this);
    input.off(Phaser.Input.Events.GAME_OUT, this.onCardTooltipPointerLeave, this);
  }

  private onCardTooltipPointerMove(pointer: Phaser.Input.Pointer): void {
    this.syncCardTooltip(pointer, this.cardTooltipInputType(pointer));
  }

  private onCardTooltipPointerDown(pointer: Phaser.Input.Pointer): void {
    // A secondary (right) press opens the context menu, which owns the card's
    // presentation: it must never arm a hover dwell underneath the menu
    // (RISE-0MWO84GB3005W79O AC4). The menu's own `show` dismisses any tooltip
    // that was already up.
    if (pointer?.button === 2) {
      this.dismissCardTooltip();
      return;
    }
    // A finger on a card is a press-and-hold, so it earns the short touch
    // dwell; a mouse press keeps the hover dwell (a click is not a hold, and
    // the pointer is already resting on the face by then).
    this.syncCardTooltip(pointer, this.cardTooltipInputType(pointer));
  }

  private onCardTooltipPointerUp(pointer: Phaser.Input.Pointer): void {
    // Touch: lifting the finger ends the hold even though the pointer position
    // is still inside the face — this cancels a dwell that has not completed
    // yet, so no tooltip appears after the gesture ended. A mouse release is a
    // click, not a dismissal.
    if (pointer?.wasTouch) this.hideCardTooltip();
  }

  private onCardTooltipPointerLeave(): void {
    this.hideCardTooltip();
  }

  /**
   * Which configured dwell applies to this pointer (RISE-0MWNEACUU009KOTH).
   *
   * Phaser tags a touch pointer `wasTouch` for its whole lifetime (the flag
   * outlives the gesture), so the touch hold is selected for a finger and the
   * mouse dwell for everything else — including a finger drag, which keeps the
   * short hold and must not be conflated with a mouse hover.
   */
  private cardTooltipInputType(pointer: Phaser.Input.Pointer): TooltipInputType {
    return pointer?.wasTouch ? 'touch' : 'hover';
  }

  /**
   * Reconcile the raise with the **live** pointer, once per frame.
   *
   * The raise is a momentary presentation of a covered member: while the
   * pointer rests on the card it stays in front, and it is back at its exact
   * resting fan transform the moment the pointer is somewhere else. Every
   * pointer path drives that through the event router, but a path can move the
   * pointer without the router hearing it — Phaser's input manager keeps
   * tracking the mouse while the scene's input plugin is switched off (a
   * pointer-owning overlay, a hand drag or a gated presentation beat owns
   * input), and a `setInteractive` re-registration after a repaint can drop the
   * first move. Relying on events alone therefore leaves a lifted card behind
   * until the next board interaction repaints it, which is exactly the sticky
   * raise the producer reported (RISE-0MW6M69LE004Z0QG AC1/AC3).
   *
   * The tick guards only the stateful things — the **raise** and a **pending
   * or shown tooltip** — and is a no-op on every frame where neither is live,
   * so the common pointer path costs nothing and a tooltip on an un-raised face
   * (a hand card, a stack's top card) is never touched by a suppression flag
   * that only owns the board during a drag or a gated beat. When a raise **is**
   * live the tick re-uses the same both-face ownership rule, the same scratch
   * matrices and the same dismissal
   * ({@link hideCardTooltip}) as the event path, so it can never disagree with
   * it.
   *
   * A tooltip that is **pending or shown** on an un-raised face (a hand card)
   * is cancelled by the overlay check below as well, so a dwell started before
   * a pointer-owning overlay opened can never surface a tooltip on top of it
   * (RISE-0MWNEACUU009KOTH). A drag or a gated presentation beat suppresses
   * only the **raise** — the overlay is left alone, because a tooltip over a
   * played-out board is not what the suppression is for.
   */
  private onCardTooltipTick(): void {
    if (!this.raisedCard && this.cardTooltipDwell.face === undefined) return;
    const pointer = this.scene.input?.activePointer;
    if (!pointer) return;
    // A lifted finger has no hover position: the touch paths dismiss
    // explicitly (`POINTER_UP` / `GAME_OUT`), so the tick must not resurrect a
    // raise for a pointer that is merely parked.
    if (pointer.wasTouch && !pointer.isDown) return;

    // A pointer-owning overlay makes the board behind it not hoverable: the
    // raise is dropped and a pending tooltip is cancelled, so a dwell started
    // before the settings/help panel or the game-over modal opened can never
    // surface a tooltip on top of it (RISE-0MWNEACUU009KOTH).
    if (this.cardHoverBlocked()) {
      this.hideCardTooltip();
      return;
    }

    if (!this.raisedCard) return;

    if (this.cardRaiseSuppressed()) {
      // The raised card is the tooltip owner, so restoring it hides the stale
      // tooltip with it (the same pair the event path drops together).
      this.hideCardTooltip();
      return;
    }

    const world = this.livePointerWorld(pointer);
    if (!this.raisedCardOwnsPoint(world.x, world.y)) {
      this.hideCardTooltip();
    }
  }

  /**
   * The pointer's live position in **world** coordinates.
   *
   * `pointer.worldX`/`worldY` are refreshed by Phaser's hit test, which only
   * runs while the scene's input plugin is dispatching, so they can lag the
   * real pointer. Deriving the world point from the pointer's live screen
   * position keeps {@link onCardTooltipTick} honest on exactly the paths where
   * no event is dispatched (RISE-0MW6M69LE004Z0QG AC1).
   */
  private livePointerWorld(pointer: Phaser.Input.Pointer): Phaser.Math.Vector2 {
    const camera = this.scene.cameras?.main;
    if (!camera) {
      this.cardHoverTickPoint.set(pointer.worldX, pointer.worldY);
      return this.cardHoverTickPoint;
    }
    camera.getWorldPoint(pointer.x, pointer.y, this.cardHoverTickPoint);
    return this.cardHoverTickPoint;
  }

  /**
   * The card face under the pointer, or `undefined`, while owning the raise.
   *
   * One router drives **both** the tooltip and the hover raise so they can
   * never disagree (RISE-0MW11SN8O005WV49 AC3). In order:
   *
   * 0. While a pointer-owning overlay is open (the settings panel, the help
   *    panel, a game-over modal) the board behind it is **not** hoverable: any
   *    raise is dropped and no face answers. The geometric
   *    `cardTooltipEntryAt` cannot see the overlay, so without this a raised
   *    card would survive the player moving onto the panel (AC1/AC3).
   * 1. A **raised card owns the hover** while the pointer stays inside the
   *    overlap of its **resting** and **raised** fan faces. This stickiness
   *    is what stops raising a card from
   *    re-targeting it to a neighbour or oscillating as the face moves; the
   *    lifted face is a presentation-only step and must never extend the
   *    ownership zone ({@link raisedCardOwnsPoint}, evaluated per pointer
   *    event and again once per frame by {@link onCardTooltipTick}).
   * 2. While the raise is **suppressed** (a hand drag owns depth, or a gated
   *    presentation beat owns the board) any raise is dropped and the ordinary
   *    front-most face rule answers, so a raised card can never hide the drag
   *    fan, the legal-slot glow or a face-off panel (AC4).
   * 3. Otherwise the shipped front-most rule ({@link cardTooltipEntryAt}) picks
   *    the face the player can see, and a **covered** board member is raised
   *    along its fan axis. The previous owner is always restored first, so at
   *    most one card is raised board-wide.
   */
  private resolveCardHover(pointer: Phaser.Input.Pointer): CardTooltipEntry | undefined {
    if (!pointer) return undefined;

    if (this.cardHoverBlocked()) {
      this.restoreRaisedCard();
      return undefined;
    }

    if (this.cardRaiseSuppressed()) {
      this.restoreRaisedCard();
      return this.cardTooltipEntryAt(pointer);
    }

    const owner = this.raisedCard;
    // The raise is a presentation-only displacement of the face: the pointer is
    // judged against the overlap of the member's **resting** fan transform (the
    // geometry it will return to) and its **raised** (visible) transform — the
    // card owns the pointer only while it is on both the card as painted and
    // the card as it rests ({@link raisedCardOwnsPoint}). Judging either face
    // alone leaves a dead band on one side: the lifted face extends past the
    // resting footprint (a pointer beside the resting card keeps the raise
    // alive until a repaint), while the resting footprint overhangs the lifted
    // face onto the covering member's visible territory (a pointer that has
    // moved past the visible card stays "inside" the resting card).
    // RISE-0MW6M69LE004Z0QG AC1/AC2.
    if (owner && this.raisedCardOwnsPoint(pointer.worldX, pointer.worldY)) {
      return owner.entry;
    }

    const entry = this.cardTooltipEntryAt(pointer);
    if (!entry) {
      this.restoreRaisedCard();
      return undefined;
    }
    const info = this.boardCardHoverInfo(entry.container);
    if (info?.covered) {
      this.raiseCard(entry, info);
    } else {
      this.restoreRaisedCard();
    }
    return entry;
  }

  /**
   * Describe a board card container for the hover router, or `undefined` when
   * the container is not a board card (a hand card, a card back, a flight
   * ghost).
   *
   * Every painted board member carries the `boardSide`/`boardSlot`/`cardId`
   * data {@link paintBoardStack} sets, plus its `stackIndex`/`stackDepth` — the
   * same facts the rules accessors read, so the router never re-derives the
   * stack order.
   */
  private boardCardHoverInfo(
    container: Phaser.GameObjects.Container,
  ): { side: BoardSide; slot: number; index: number; depth: number; covered: boolean } | undefined {
    const side = container.getData('boardSide') as BoardSide | undefined;
    const slot = container.getData('boardSlot') as number | undefined;
    const index = container.getData('stackIndex') as number | undefined;
    const depth = container.getData('stackDepth') as number | undefined;
    if (
      (side !== 'player' && side !== 'adversary') ||
      typeof slot !== 'number' ||
      typeof index !== 'number' ||
      typeof depth !== 'number'
    ) {
      return undefined;
    }
    // The top member (last painted) is never covered; every lower member is
    // at least partly covered by the members painted after it.
    return { side, slot, index, depth, covered: index < depth - 1 };
  }

  /**
   * Raise a covered board card: bring it above every stack-mate and the
   * legal-target indicator band, and step it towards its **uncovered** side
   * (see {@link stackMemberRaise}), so the raised face keeps the pointer that
   * triggered it.
   *
   * Restores the previous owner first so only one card is ever raised. The
   * resting transform is **recomputed** from {@link stackFanSpreads} on
   * restore (never stored per event), so the fan stays the single source of
   * the resting position and rotation; the resting **display-list index** is
   * captured here because only the card itself knows the list position the
   * raise is about to perturb.
   */
  private raiseCard(
    entry: CardTooltipEntry,
    info: { side: BoardSide; slot: number; index: number; depth: number },
  ): void {
    if (this.raisedCard?.entry.container === entry.container) return;
    this.restoreRaisedCard();

    const { container } = entry;
    if (!container.active) return;
    const spreads = stackFanSpreads(info.depth, { budget: this.stackFanBudget() });
    const raise = stackMemberRaise(spreads, info.index);
    if (!raise.covered) return;

    const centre = this.boardSlotPosition(info.slot);
    const y =
      centre.y + (info.side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET);
    const restDepth = container.depth;
    const restListIndex = this.scene.children.getIndex(container);
    container.setDepth(RISING_CARD_RAISE_DEPTH);
    container.setPosition(centre.x + raise.raised.offset, y);
    container.setRotation(raise.raised.angle);
    this.raisedCard = {
      entry,
      side: info.side,
      slot: info.slot,
      index: info.index,
      depth: info.depth,
      restDepth,
      restListIndex,
    };
  }

  /**
   * Restore the raised card to its exact resting presentation — the offset,
   * rotation and depth {@link stackFanSpreads} prescribes for its index, and
   * the display-list index it occupied at rest — then forget it. A no-op when
   * nothing is raised.
   *
   * The display-list position matters as much as the depth value: every at-rest
   * board card sits on the Phaser default depth `0`, so a stack's z-order is
   * its display-list (paint) order (RISE-0MWBXMJXW0089NDF). Phaser's depth
   * sort is **stable** and keyed only on depth, so reverting the raise's depth
   * alone leaves the card where the sort moved it — after its stack-mates —
   * and it keeps painting in front of them (RISE-0MW6M69LE004Z0QG AC1).
   */
  private restoreRaisedCard(): void {
    const raised = this.raisedCard;
    if (!raised) return;
    this.raisedCard = undefined;

    const { container } = raised.entry;
    if (!container.active) return;
    const rest = stackMemberRaise(
      stackFanSpreads(raised.depth, { budget: this.stackFanBudget() }),
      raised.index,
    ).rest;
    const centre = this.boardSlotPosition(raised.slot);
    const y =
      raised.side === 'player'
        ? centre.y + RISING_BOARD_CARD_OFFSET
        : centre.y - RISING_BOARD_CARD_OFFSET;
    this.restoreDisplayListIndex(container, raised.restListIndex);
    container.setDepth(raised.restDepth);
    container.setPosition(centre.x + rest.offset, y);
    container.setRotation(rest.angle);
  }

  /**
   * Re-insert a restored card at the display-list index it occupied at rest.
   *
   * The raise moves the card past its stack-mates (it is given
   * `RISING_CARD_RAISE_DEPTH`), which permutes the display list; because the
   * board's at-rest depth is `0` for every card and Phaser's depth sort is
   * stable and keyed only on depth, reverting the depth value does **not** undo
   * the permutation — the card would stay painted above its stack-mates. Moving
   * it back before the next depth sort restores the paint order as well as the
   * transform (RISE-0MW6M69LE004Z0QG AC1).
   *
   * Guarded so a repaint that destroyed or re-ordered the list between raise
   * and restore can never throw on the hover path.
   */
  private restoreDisplayListIndex(
    container: Phaser.GameObjects.Container,
    restIndex: number,
  ): void {
    const children = this.scene.children;
    if (!children || restIndex < 0) return;
    const currentIndex = children.getIndex(container);
    if (currentIndex === -1 || currentIndex === restIndex) return;
    if (restIndex >= children.list.length) return;
    children.moveTo(container, restIndex);
  }

  /**
   * Drop any hover raise immediately (e.g. when a hand drag starts, so the
   * drag fan and the legal-slot glow are never covered).
   *
   * Public so the turn controller can clear the raise at the exact moment its
   * drag begins; the ongoing suppression is supplied by {@link cardRaiseSuppressed}.
   */
  clearCardRaise(): void {
    this.restoreRaisedCard();
  }

  /**
   * Whether the hover raise must be suppressed right now.
   *
   * A drag fan owns depth and the legal-slot glow/chevron advertise its drop, so
   * raising a board card then would cover them (AC4). A gated presentation beat
   * likewise owns the board. Read through the scene's optional controller —
   * replay/test scenes without one simply never suppress — never by reaching
   * into private controller state.
   */
  private cardRaiseSuppressed(): boolean {
    const controller = (
      this.scene as unknown as {
        turnController?: {
          isResolutionSequencePlaying?: boolean;
          isCardDragInFlight?: boolean;
        };
      }
    ).turnController;
    return Boolean(
      controller?.isResolutionSequencePlaying || controller?.isCardDragInFlight,
    );
  }

  /**
   * Whether a pointer-owning overlay currently covers the board.
   *
   * The shipped settings and help panels and the game-over modal are painted
   * **above** every card, but {@link cardTooltipEntryAt} tests card faces
   * geometrically and cannot see them, and a raised card's own stickiness
   * would keep the hover alive over the overlay. So the board is treated as
   * not hoverable while one is open: moving onto it restores any raise and
   * hides the tooltip (AC1/AC3). Read through the scene's public fields, so a
   * replay/test scene without them simply never blocks.
   */
  private cardHoverBlocked(): boolean {
    const scene = this.scene as unknown as {
      settingsPanel?: { isOpen?: boolean };
      helpPanel?: { isOpen?: boolean };
      gameOverOverlay?: unknown;
      contextMenuView?: { isOpen?: boolean };
    };
    return Boolean(
      scene.settingsPanel?.isOpen ||
        scene.helpPanel?.isOpen ||
        scene.gameOverOverlay ||
        // The right-click menu is a DOM overlay the geometric hover test cannot
        // see; while it is open the board behind it is not hoverable, so a dwell
        // started before it opened can never surface a tooltip on top of it
        // (RISE-0MWO84GB3005W79O AC4).
        scene.contextMenuView?.isOpen ||
        // The compact face-off confirmation dialog is a game-local surface the
        // geometric hover test cannot see either (RISE-0MY64FNEJ002XHLK).
        this.faceOffConfirmationOpen,
    );
  }

  /**
   * Show the tooltip of the face under the pointer, or hide the active one.
   *
   * The raise and the tooltip share one owner ({@link resolveCardHover}), so the
   * tooltip always describes the card the player is looking at.
   *
   * **Hover intent (RISE-0MWNEACUU009KOTH).** The raise stays **immediate** —
   * a covered stack member pops to the front the instant the pointer reaches
   * it — while the overlay waits for the dwell. The engine manager owns the
   * timer (`delayMs` for a mouse hover, `touchDelayMs` for a finger held
   * down), so this router only has to:
   *
   * 1. hand it the right input type, so a touch hold uses the shorter dwell;
   * 2. cancel the **previous** face's pending show before starting a new one —
   *    the engine keeps a pending show's timer running across `show()` calls,
   *    so without the cancel a new card's tooltip could appear the instant the
   *    old face's dwell expired (and moving between faces would never re-arm);
   * 3. keep the pending anchor honest — every move within the face re-issues
   *    `show()`, which the engine treats as "refresh the pending content and
   *    anchor" without restarting the dwell, so the overlay lands at the
   *    **live** pointer when the dwell completes;
   * 4. once the dwell has elapsed (`'hold'`) the tooltip is up, so further
   *    movement is only an **anchor** update: the router hands the live pointer
   *    to `reanchor()`, which moves the visible overlay in place. Re-issuing
   *    `show()` here would schedule a second dwell and leave the overlay frozen
   *    at its old anchor until it fired (RISE-0MWNEACUU009KOTH AC3 — the delay
   *    gates *appearance*, not *following*). Moving *within* the face therefore
   *    never hides, re-shows or re-arms anything (no flicker), and every
   *    dismissal path ({@link hideCardTooltip}) cancels the pending show with
   *    the raise.
   */
  private syncCardTooltip(
    pointer: Phaser.Input.Pointer,
    inputType: TooltipInputType = 'hover',
  ): void {
    const entry = this.resolveCardHover(pointer);
    if (!entry) {
      this.hideCardTooltip();
      return;
    }
    const manager = this.tooltipManager();
    if (!manager) return;

    const nowMs = this.scene.time?.now ?? 0;
    const decision = this.cardTooltipDwell.decide(
      entry.container,
      cardTooltipDelayMs(inputType),
      nowMs,
    );
    if (decision === 'hold') {
      // The dwell has elapsed and this face owns the tooltip: follow the
      // pointer by moving the visible overlay. `show()` would arm a second
      // dwell and leave the overlay frozen at its old anchor (AC3).
      manager.reanchor(pointer.worldX, pointer.worldY);
      return;
    }

    if (decision === 'show') {
      // A new face owns the tooltip: drop the previous face's pending show (or
      // its visible overlay) first. The raise was already applied by
      // `resolveCardHover`, so this cancellation deliberately leaves it alone.
      this.tooltipManager()?.hide();
    }

    manager.show(entry.buildContent(), pointer.worldX, pointer.worldY, undefined, inputType);
  }

  /**
   * Hide the shared tooltip, forget which card owned it and cancel any pending
   * show.
   */
  private hideCardTooltip(): void {
    // Dismissal clears both together: the raised card and the tooltip share an
    // owner, so leaving the face (or GAME_OUT / BLUR / HIDDEN / a touch
    // release / a pointer-owning overlay / a repaint) restores the board and
    // hides the overlay in one step (AC3). `hide()` on the manager also
    // cancels a show that is still waiting out its dwell, so no tooltip can
    // appear after the interaction ended (RISE-0MWNEACUU009KOTH).
    this.restoreRaisedCard();
    this.cardTooltipDwell.reset();
    this.tooltipManager()?.hide();
  }

  /**
   * Hide the shared card tooltip and clear its bookkeeping.
   *
   * Public because the right-click menu supersedes the hover overlay: opening
   * the menu hides any tooltip for the pressed card, and closing it must leave
   * no pending dwell that could resurrect a stale overlay
   * (RISE-0MWO84GB3005W79O AC4/AC5). It funnels into {@link hideCardTooltip}, so
   * the menu, the pointer router and teardown can never disagree about what
   * "dismissed" means.
   */
  dismissCardTooltip(): void {
    this.hideCardTooltip();
  }

  /**
   * Mark the compact `Initiate Face-Off?` confirmation dialog open or closed
   * so the card-hover router treats the board and hand beneath it as not
   * hoverable (RISE-0MY64FNEJ002XHLK). Opening the block also dismisses any
   * tooltip that was already pending or showing, mirroring the game-over
   * modal's hover block.
   */
  setFaceOffConfirmationOpen(open: boolean): void {
    this.faceOffConfirmationOpen = open;
    if (open) this.hideCardTooltip();
  }

  /**
   * The top-most card face under the pointer, or `undefined`.
   *
   * Walks the registrations newest-first (a later sibling — a stack's top card
   * — is painted above an earlier one), so overlapping faces always resolve to
   * the card the player can actually see. Faces that are hidden, inactive or
   * have had input disabled are skipped.
   */
  private cardTooltipEntryAt(
    pointer: Phaser.Input.Pointer,
  ): CardTooltipEntry | undefined {
    if (!pointer) return undefined;
    for (let index = this.cardTooltipCards.length - 1; index >= 0; index -= 1) {
      const entry = this.cardTooltipCards[index]!;
      // A raised card answers the pointer only at the overlap of its **resting**
      // and **raised** fan faces ({@link raisedCardOwnsPoint}): it is the card
      // that will return there, and neither the lifted step nor the resting
      // overhang may claim hover the player cannot see (RISE-0MW6M69LE004Z0QG
      // AC1).
      const raised = this.raisedCard;
      const contains =
        raised && raised.entry === entry
          ? this.raisedCardOwnsPoint(pointer.worldX, pointer.worldY)
          : this.cardFaceContains(entry.container, pointer.worldX, pointer.worldY);
      if (contains) {
        return entry;
      }
    }
    return undefined;
  }

  /**
   * Whether a world point still belongs to the currently raised board member.
   *
   * The hover raise pops a covered member to the front and steps it along its
   * fan axis to make it readable (AC2); the moment the pointer is not on the
   * card the raise must restore it (AC1). The ownership zone is the
   * **overlap** of the two congruent faces — the card as it rests and the
   * same card as it is painted while raised. Both have the same tilt and sit
   * at the same slot offset on the card's side; the raised face is the resting
   * face displaced by the lift towards the member's uncovered side:
   *
   * - Judging the **resting** face alone (the RISE-0MW6M69LE004Z0QG 11-13
   *   fix) fixed the dead band on the step side but let the raise survive a
   *   pointer on the covering member's own visible face: the resting face
   *   overhangs the raised face on the covering side, so a pointer that moved
   *   past the visible card yet stayed inside the resting footprint kept the
   *   raised member in front while the mouse sat on the next card.
   * - Judging the **raised** (live) face alone is the pre-11-13 rule: the
   *   lifted face extends `RISING_CARD_RAISE_LIFT_PX` past the resting
   *   footprint, so a pointer that had drifted off the resting card but was
   *   still inside the lifted face kept the raise alive until a repaint.
   *
   * Requiring **both** faces gives the raise exactly its momentary footprint:
   * the pointer is on the card the player sees in front (the raised face) and
   * on the card's own resting footprint (the honest ownership zone). Leaving
   * that overlap in any direction — onto the covering stack-mate, into the
   * step-side dead band, or off the stack — restores immediately, on the
   * event path and on the per-frame tick alike.
   */
  private raisedCardOwnsPoint(worldX: number, worldY: number): boolean {
    const raised = this.raisedCard;
    if (!raised) return false;
    const { container } = raised.entry;
    if (!container.active || !container.visible) return false;
    if (container.input && !container.input.enabled) return false;

    // Exactly the geometry {@link raiseCard}/{@link restoreRaisedCard} apply:
    // the resting offset/rotation for its index at the current fan budget, and
    // the same face stepped by the lift, at the slot centre on the card's side
    // (identity parent, scale 1).
    const spreads = stackFanSpreads(raised.depth, { budget: this.stackFanBudget() });
    const raise = stackMemberRaise(spreads, raised.index);
    const centre = this.boardSlotPosition(raised.slot);
    const y =
      centre.y + (raised.side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET);
    const scaleX = container.scaleX;
    const scaleY = container.scaleY;
    this.cardTooltipMatrix.applyITRS(
      centre.x + raise.rest.offset,
      y,
      raise.rest.angle,
      scaleX,
      scaleY,
    );
    this.cardTooltipMatrix.applyInverse(worldX, worldY, this.cardTooltipPoint);
    if (
      !Phaser.Geom.Rectangle.Contains(
        this.cardTooltipFaceRect,
        this.cardTooltipPoint.x,
        this.cardTooltipPoint.y,
      )
    ) {
      return false;
    }
    this.cardTooltipRaiseMatrix.applyITRS(
      centre.x + raise.raised.offset,
      y,
      raise.raised.angle,
      scaleX,
      scaleY,
    );
    this.cardTooltipRaiseMatrix.applyInverse(worldX, worldY, this.cardTooltipPoint);
    return Phaser.Geom.Rectangle.Contains(
      this.cardTooltipFaceRect,
      this.cardTooltipPoint.x,
      this.cardTooltipPoint.y,
    );
  }

  /** Whether a world point falls inside a card container's whole face. */
  private cardFaceContains(
    container: Phaser.GameObjects.Container,
    worldX: number,
    worldY: number,
  ): boolean {
    if (!container.active || !container.visible) return false;
    // A face whose input has been switched off is presentation only (the
    // victory-point flight ghost), so it must stay silent like a card back.
    if (container.input && !container.input.enabled) return false;
    container.getWorldTransformMatrix(this.cardTooltipMatrix, this.cardTooltipParentMatrix);
    this.cardTooltipMatrix.applyInverse(worldX, worldY, this.cardTooltipPoint);
    return Phaser.Geom.Rectangle.Contains(
      this.cardTooltipFaceRect,
      this.cardTooltipPoint.x,
      this.cardTooltipPoint.y,
    );
  }

  /** The scene's shared tooltip manager, when one exists. */
  private tooltipManager(): TooltipManager | undefined {
    // The scene exposes the manager as an optional field; the renderer stays
    // decoupled from the concrete scene type so replay/test scenes without a
    // manager keep working.
    return (this.scene as unknown as { tooltipManager?: TooltipManager }).tooltipManager;
  }

  /**
   * Paint the circular strength badge from the shared badge metrics.
   *
   * The badge shows **this card's own** strength: the authored value on an
   * ordinary card, or the attrition-reduced value when the card has absorbed
   * damage (`surfacing.strength`, `RISE-0MVXY8JUX004RBAK`). Every member of a
   * board stack paints its own badge — never a summed stack total
   * (`RISE-0MW122SOF006HFB7` AC1).
   *
   * The badge circle's colour is keyed by the displayed value clamped to the
   * 1–3 palette ({@link badgeStrengthValue}), and its numeral is a single digit
   * at the shared {@link BADGE_NUMERAL_FONT_SIZE}. The circle and its numeral
   * are named (`strength-badge-<id>` / `strength-badge-numeral-<id>`) so unit
   * and browser tests can locate them. No `×N` count pill is painted on a card
   * face (the `CARD_STACK_COUNT_*` geometry and `createStackCountBadge` were
   * removed): a stack's depth reads in the face-off panel and the tooltip.
   */
  private createStrengthBadge(
    strength: number,
    cardId: string,
    surfacing: FaceSurfacingOptions = {},
  ): Phaser.GameObjects.Container {
    const group = this.scene.add.container(0, 0, []);
    group.setName(`strength-badge-group-${cardId}`);
    if (surfacing.hideStrength) return group;

    const displayed = surfacing.strength ?? strength;
    const colour = BADGE_COLOURS[badgeStrengthValue(displayed)];
    const numeralColour = BADGE_NUMERAL_COLOURS[badgeStrengthValue(displayed)];
    const centre = toCardRelative(BADGE_CENTRE);

    const badge = this.scene.add.circle(centre.x, centre.y, BADGE_RADIUS, colour);
    // A card that has absorbed attrition damage keeps its reduced numeral **and**
    // gains a distinctly coloured stroke, so a player who does not know the
    // card's authored strength can still tell a damaged card from a naturally
    // weak one (parent RISE-0MVWWBT8Y009FMZ6). Undamaged cards keep the shipped
    // cream stroke, so the flag-off face paints exactly as it always did.
    const damaged = (surfacing.strengthReduction ?? 0) > 0;
    if (damaged) {
      badge.setStrokeStyle(2, BADGE_DAMAGED_STROKE_COLOUR, 1);
    } else {
      badge.setStrokeStyle(1.5, 0xf2ecd9, 0.85);
    }
    badge.setName(`strength-badge-${cardId}`);

    const numeral = this.scene.add
      .text(centre.x, centre.y, formatStrengthLabel(displayed), {
        fontSize: `${BADGE_NUMERAL_FONT_SIZE}px`,
        fontStyle: 'bold',
        color: numeralColour,
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    numeral.setName(`strength-badge-numeral-${cardId}`);

    group.add([badge, numeral]);
    return group;
  }

  // ── Refresh ─────────────────────────────────────────────

  /**
   * Close an open right-click menu because the board is being repainted.
   *
   * The menu is built at event time from the live renderer model, but a repaint
   * destroys the faces it describes — so it must be dismissed with them rather
   * than left pointing at a card that no longer exists
   * (RISE-0MWO84GB3005W79O AC6/AC7). The scene owns the menu; this is the one
   * direction the renderer takes, and it tolerates a scene without one.
   */
  private dismissContextMenuOnRepaint(): void {
    const scene = this.scene as unknown as {
      contextMenuView?: { dismiss?: () => void };
    };
    scene.contextMenuView?.dismiss?.();
  }

  /** Repaint every band and the HUD from the current state. */
  refreshAll(): void {
    // A repaint invalidates the card any open context menu was built for, so
    // close it before the fresh faces replace the old ones (RISE-0MWO84GB3005W79O
    // AC6/AC7). The scene owns the menu; the renderer only asks it to dismiss.
    this.dismissContextMenuOnRepaint();
    this.drawDeckModel.setSpirits(this.state.drawDeck);
    this.drawDeckPile.update();
    this.adversaryDeckModel.setSpirits(this.state.adversaryDeck);
    this.adversaryDeckPile.update();
    // AC2: the per-side discard piles repaint with every state change that
    // moves a card into a discard pile (and back out again on undo/redo).
    this.playerDiscardModel.setSpirits(this.state.playerDiscard);
    this.refreshDiscardPile('player');
    this.adversaryDiscardModel.setSpirits(this.state.adversaryDiscard);
    this.refreshDiscardPile('adversary');
    this.handView.setCards(this.toCards(this.resolveHandCards(this.state.hand)));
    this.applyHandDepths(this.handView);
    this.adversaryHandView.setCards(
      this.toCards(this.resolveAdversaryHandCards(this.state.adversaryHand)),
    );
    this.applyHandDepths(this.adversaryHandView);
    this.rebuildBoard();
    this.refreshHud();
  }

  /**
   * Paint the hand z-layer over a freshly rebuilt hand row
   * (RISE-0MW7VDIAG0066NDK).
   *
   * `HandView.setCards` rebuilds every card sprite and re-assigns its per-card
   * `depth = index`, so a hand card would drop back onto the board's default
   * depth `0` and lose the overlap. This re-applies the explicit hand band —
   * `RISING_HAND_DEPTH + index × RISING_HAND_DEPTH_STEP` — restoring the whole
   * row above the timeline/board cards and their indicators while keeping the
   * row's own left-to-right order and staying under every transient overlay (see
   * {@link RISING_HAND_DEPTH}). The ascending-with-index steps are the hand
   * row's half of the at-rest z-order contract (RISE-0MWBXMJXW0089NDF):
   * left → right = back → front, so a card to the right renders above its left
   * neighbour at rest. It must run after **every** `setCards` rebuild
   * ({@link refreshAll} and {@link setAdversaryFacesHidden}); a new rebuild site
   * must call it too.
   *
   * Presentation only: the depth is a rendering detail, so no rule, state or
   * save behaviour reads it.
   */
  applyHandDepths(view: HandView = this.handView): void {
    const sprites = view.getSprites() as Array<
      Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Depth
    >;
    sprites.forEach((sprite, index) => {
      sprite.setDepth(RISING_HAND_DEPTH + index * RISING_HAND_DEPTH_STEP);
    });
  }

  /**
   * Repaint only the HUD counters (both victory-point totals) without
   * rebuilding the card rows.
   */
  refreshHud(): void {
    this.playerVpText.setText(`Player VP ${this.state.playerVp}`);
    this.adversaryVpText.setText(`Adversary VP ${this.state.adversaryVp}`);
  }

  /**
   * Resolve the player hand's ids to their **card entities**, keeping moments.
   *
   * A composed draw stream holds figure ids and moment ids in one array, so the
   * hand resolver keeps every moment (`findMomentById`) alongside the spirits
   * (`rosterById`) — an unknown id contributes nothing (RISE-0MWR1A414003RSF3
   * AC3). The render callback then branches on {@link isMomentId}.
   */
  private resolveHandCards(ids: readonly string[]): (Spirit | MomentCard)[] {
    const cards: (Spirit | MomentCard)[] = [];
    for (const id of ids) {
      const spirit = this.rosterById.get(id);
      if (spirit) {
        cards.push(spirit);
        continue;
      }
      const moment = findMomentById(id);
      if (moment) cards.push(moment);
    }
    return cards;
  }

  /**
   * Resolve the adversary hand's ids to their card entities, keeping moments.
   *
   * The adversary hand's twin of {@link resolveHandCards}: a moment in the
   * hidden adversary hand still resolves (so it can be painted face-down), and
   * a face-up hand paints it through {@link renderMomentFace}
   * (RISE-0MWR1A414003RSF3 AC3).
   */
  private resolveAdversaryHandCards(ids: readonly string[]): (Adversary | MomentCard)[] {
    const cards: (Adversary | MomentCard)[] = [];
    for (const id of ids) {
      const adversary = this.adversaryById.get(id);
      if (adversary) {
        cards.push(adversary);
        continue;
      }
      const moment = findMomentById(id);
      if (moment) cards.push(moment);
    }
    return cards;
  }

  /**
   * The discard pile painted for one side.
   *
   * The player's face-up pile and the adversary's face-up pile are symmetric
   * views of `state.playerDiscard` / `state.adversaryDiscard`; every flight
   * helper addresses them by side rather than by view so a caller (the turn
   * controller) never has to pick the display object itself.
   */
  private discardPileFor(side: BoardSide): PileView {
    return side === 'player' ? this.playerDiscardPile : this.adversaryDiscardPile;
  }

  /**
   * The moment face currently painted over one side's discard pile.
   *
   * `undefined` when the painted top is a figure (which paints its own
   * portrait texture) or the pile is empty. Public because the face is the
   * pile's readable top: presentation code and the discard-pile specs both read
   * it rather than reaching into the display list by name
   * (RISE-0MWSD32PZ002W1TY AC1).
   */
  discardMomentFace(side: BoardSide): Phaser.GameObjects.Container | undefined {
    return this.discardMomentFaces.get(side);
  }

  /**
   * Repaint one discard pile and keep its sprite at the shared card size.
   *
   * The top card paints a portrait texture (140×190), while the empty-state
   * back is card-sized; re-applying the display size after `update()` keeps
   * both states the same on-screen footprint (a pile never jumps size when a
   * card lands on it, and never spills over the neighbouring draw pile).
   *
   * When the side is *held* (a discarded card is in flight to it) the pile's
   * pre-flight look is re-applied after the repaint: the count still advances
   * with the state, but the new top card only appears once the flight lands
   * ({@link releaseDiscardPile}).
   */
  private refreshDiscardPile(side: BoardSide): void {
    const pile = this.discardPileFor(side);
    const sprite = pile.getSprite();
    pile.update();
    sprite.setDisplaySize(RISING_CARD_W, RISING_CARD_H);
    const hold = this.discardPileHolds.get(side);
    if (hold) {
      sprite.setTexture(hold.textureKey);
      sprite.setAlpha(hold.alpha);
      // Hold the count with the top face: the player sees the pile exactly as
      // it was until the last flight lands, then both the new top and the new
      // count appear together (RISE-0MWKLL30H008RCHX). The model is already the
      // post-discard one; only the painted count is deferred.
      pile.getCountText().setText(hold.countText);
    }
    // A moment's face is a Container, so the pile's texture slot can never show
    // it: paint the moment face over the pile here. While the pile is held the
    // overlay keeps the pre-flight top (the held moment, or nothing at all when
    // the held top was a figure or the pile was empty), so the incoming card
    // stays "in the air" exactly as the texture and the count do
    // (RISE-0MWSD32PZ002W1TY AC1/AC2).
    this.refreshDiscardMomentFace(
      side,
      hold ? hold.momentId : discardTopMomentId(this.discardTopId(side)),
    );
  }

  /**
   * Paint (or clear) the moment face over one side's discard pile.
   *
   * The overlay is rebuilt only when the moment on top changes, and it is
   * always destroyed before a replacement, so a repaint can never stack a
   * second face on the pile (RISE-0MWSD32PZ002W1TY AC4). It is **not**
   * interactive: the discard zone sits underneath, and a face that swallowed
   * the pointer would break the discard gesture the pile is a target for (the
   * discard-flight ghost is disabled for the same reason).
   */
  private refreshDiscardMomentFace(side: BoardSide, momentId: string | undefined): void {
    const existing = this.discardMomentFaces.get(side);
    if (existing && momentId && existing.name === discardMomentFaceName(side, momentId)) return;
    if (existing) {
      existing.destroy();
      this.discardMomentFaces.delete(side);
    }
    if (!momentId) return;
    const moment = findMomentById(momentId);
    if (!moment) return;
    const centre =
      side === 'player' ? this.layout.discard.center : this.layout.adversaryDiscard.center;
    const face = this.renderMomentFace('board', moment);
    face.setName(discardMomentFaceName(side, momentId));
    face.setPosition(centre.x, centre.y);
    face.setDepth(RISING_DISCARD_MOMENT_DEPTH);
    face.disableInteractive();
    this.discardMomentFaces.set(side, face);
  }

  /** The id on top of one side's discard pile, or `undefined` when it is empty. */
  private discardTopId(side: BoardSide): string | undefined {
    const model = side === 'player' ? this.playerDiscardModel : this.adversaryDiscardModel;
    return model.peek();
  }

  /**
   * Hold a discard pile's displayed top while a discard flight is in the air
   * (RISE-0MW18M9NJ0094BUY AC1/AC5).
   *
   * Call **before** the state change that moves the card into the pile: the
   * current texture/alpha and count are captured (the empty-state back and its
   * ghosted alpha included) and re-applied by every repaint until
   * {@link releaseDiscardPile}. The pile's resting position and size are
   * untouched — only the pending top face and count are held back.
   *
   * Holding an already-held side is a no-op, so a second call can never
   * overwrite the true pre-flight look.
   */
  holdDiscardPile(side: BoardSide): void {
    if (this.discardPileHolds.has(side)) return;
    const sprite = this.discardPileFor(side).getSprite();
    this.discardPileHolds.set(side, {
      textureKey: sprite.texture.key,
      alpha: sprite.alpha,
      countText: this.discardPileFor(side).getCountText().text,
      // The held top's moment (if it was one) is part of the pre-flight look:
      // the overlay must keep painting that face until the flight lands
      // (RISE-0MWSD32PZ002W1TY AC2).
      momentId: discardTopMomentId(this.discardTopId(side)),
    });
  }

  /**
   * Release a held discard pile and repaint it from the current state — the
   * landing beat of a discard flight, when the card has arrived and the pile
   * becomes its visible top.
   *
   * Releasing a side that is not held is harmless (an interrupted presentation
   * that never held the pile, or a duplicate landing callback).
   */
  releaseDiscardPile(side: BoardSide): void {
    if (!this.discardPileHolds.delete(side)) return;
    this.refreshDiscardPile(side);
  }

  /**
   * Build a disposable **copy** of a hand card for its discard flight
   * (RISE-0MW18M9NJ0094BUY AC1).
   *
   * A discard's repaint rebuilds the hand row, which destroys the discarded
   * card's own sprite, so the flight animates this untracked copy instead: it
   * survives recomposition, is never interactive (it must never swallow a
   * pointer aimed at the hand or the pile), is painted above the hand and the
   * board at {@link RISING_DISCARD_FLIGHT_DEPTH}, and carries the
   * `discard-flight-ghost-<cardId>` name for tests and debugging. The caller
   * starts it at the captured source and destroys it on landing
   * (`destroyAfter`), so no ghost outlives its flight.
   */
  createDiscardFlightGhost(
    spirit: Spirit,
    source: { x: number; y: number },
  ): Phaser.GameObjects.Container {
    return this.finishDiscardFlightGhost(
      this.renderSpiritFace('hand', spirit),
      spirit.id,
      source,
    );
  }

  /**
   * Build a disposable **copy** of a moment card for its discard flight
   * (RISE-0MWSJOXOJ004S00L AC1).
   *
   * The moment twin of {@link createDiscardFlightGhost}: a moment's face is a
   * Container (`renderMomentFace`), not a texture, so the card the player sees
   * leaving the hand is the moment face — never a figure face and never the
   * deck back. Untracked, non-interactive and destroyed on landing exactly like
   * the figure ghost.
   */
  createMomentDiscardFlightGhost(
    moment: MomentCard,
    source: { x: number; y: number },
  ): Phaser.GameObjects.Container {
    return this.finishDiscardFlightGhost(
      this.renderMomentFace('hand', moment),
      moment.id,
      source,
    );
  }

  /**
   * Build a disposable **copy** of a disposed board card for its
   * `instantFaceOff` disposal flight (RISE-0MW3MIV5U0031FK9 AC1/AC7).
   *
   * A disposed card that is already painted on the board is captured by
   * {@link detachBoardCardById}, so it keeps its own sprite, fan position and
   * face. The card a side has **just played** is different: the disposal capture
   * runs before the shared sequencer paints the interim pairing, so the played
   * card has no tracked board sprite yet — its own contested flight starts from
   * the hand and it is only painted on the contested slot at that flight's
   * landing. This builds the disposable copy its disposal flight animates
   * instead — the same face the board would have shown, placed at the slot cell
   * the card fought on, untracked in {@link boardSprites} (so a board rebuild
   * cannot destroy it — it is tracked only as a transient duel sprite for the
   * mid-duel repaint), non-interactive (it must never swallow a pointer) and
   * named `disposal-flight-ghost-<cardId>` for tests and debugging. The caller
   * destroys it on landing (`destroyAfter`).
   *
   * The placement motion itself is never skipped for either side: the played
   * card flies from the hand, then the settled repaint (after
   * `RISING_CASCADE_HOLD`) clears a disposed card, so this ghost exists only so
   * the disposal flight can start where the card fought rather than at the
   * pile (RISE-0MWMCVM1E005MS54).
   *
   * **Truthful strength (RISE-0MWJNHO9O000C8C1 AC1/AC3).** A duel defender
   * ghost or a disposal-flight ghost must never advertise the card's authored
   * strength: `displayedStrength` is the card's **effective** strength at the
   * moment it is staged (authored minus attrition absorbed). When supplied, the
   * badge is painted with that reduced numeral and the damaged stroke through
   * the one shared helper the face, tooltip and face-off panel use. Absent for
   * a caller that has no mid-game strength to state, which keeps the authored
   * badge (a hand-flight copy, say) byte-identical.
   *
   * @returns the copy, or `undefined` when the content for that card id is not
   * loaded — then there is nothing to present and the settled repaint carries
   * the disposal (AC7).
   */
  createDisposalFlightGhost(
    side: BoardSide,
    cardId: string,
    source: { x: number; y: number },
    displayedStrength?: number,
  ): Phaser.GameObjects.Container | undefined {
    const surfacing = this.duelSpriteSurfacing(side, cardId, displayedStrength);
    let ghost: Phaser.GameObjects.Container;
    if (side === 'player') {
      const spirit = this.rosterById.get(cardId);
      if (!spirit) return undefined;
      ghost = this.renderSpiritFace('board', spirit, surfacing);
    } else {
      const adversary = this.adversaryById.get(cardId);
      if (!adversary) return undefined;
      ghost = this.renderAdversaryFace(adversary, surfacing);
    }
    ghost.setData('cardId', cardId);
    ghost.setData('boardSide', side);
    ghost.setName(`disposal-flight-ghost-${cardId}`);
    ghost.setPosition(source.x, source.y);
    ghost.setDepth(RISING_DISCARD_FLIGHT_DEPTH);
    ghost.disableInteractive();
    this.scene.add.existing(ghost);
    // Track it like a detached board sprite so the duel can repaint its badge
    // in place through the exchanges (AC2).
    this.transientDuelSprites.set(`${side}:${cardId}`, ghost);
    return ghost;
  }

  /**
   * The truthful surfacing for a duel/disposal ghost: the card's **effective**
   * strength and the attrition damage it stands for, derived through the shared
   * {@link strengthBadgeRepaint} helper so the ghost can never disagree with
   * the face, tooltip or face-off panel (RISE-0MWJNHO9O000C8C1 AC1/AC3).
   *
   * Returns an empty surfacing when no effective strength was supplied or the
   * card's authored strength is unknown — the badge then paints its authored
   * value, exactly as before this fix.
   */
  private duelSpriteSurfacing(
    side: BoardSide,
    cardId: string,
    displayedStrength?: number,
  ): FaceSurfacingOptions {
    if (displayedStrength === undefined) return {};
    const authored = side === 'player'
      ? this.rosterById.get(cardId)?.strength
      : this.adversaryById.get(cardId)?.strength;
    if (authored === undefined) return {};
    const repaint = strengthBadgeRepaint(authored, displayedStrength);
    return {
      strength: repaint.displayed,
      ...(repaint.damaged ? { strengthReduction: repaint.strengthReduction } : {}),
    };
  }

  /**
   * Build a disposable **copy** of an adversary hand card for its discard
   * flight (RISE-0MW3MIO0F003BLPL AC1/AC2/AC3).
   *
   * The adversary's discard flies exactly like the player's — the repaint
   * rebuilds the hand row and destroys the discarded card's own sprite, so the
   * flight animates this untracked copy — but the card it shows depends on the
   * hand's mode: a face-down hand (the default) flies showing the adversary
   * deck back, so the flight gives nothing away, while a dev-revealed hand
   * flies face-up and is never forced back to a card back. The caller removes
   * the back at the landing flip's midpoint through {@link showSpiritFace},
   * the same `card-back-overlay` + reveal idiom the placement and the draw use.
   *
   * @param adversary the adversary card that was discarded.
   * @param source the card's captured hand position (never the destination).
   * @param faceDown whether the flight shows the card back (a face-down hand).
   */
  createAdversaryDiscardFlightGhost(
    adversary: Adversary,
    source: { x: number; y: number },
    faceDown = true,
  ): Phaser.GameObjects.Container {
    const ghost = this.renderAdversaryFace(adversary);
    if (faceDown) this.addCardBackOverlay(ghost, adversary.id, 'adversary');
    return this.finishDiscardFlightGhost(ghost, adversary.id, source);
  }

  /**
   * Finish a discard-flight ghost: name it, place it at the captured source,
   * lift it above the hand and the board, and detach it from the pointer so it
   * can never swallow a click aimed at the hand or the pile.
   *
   * The single finishing point for both sides' ghosts, so the name, depth and
   * interactivity cannot drift between them.
   */
  private finishDiscardFlightGhost(
    ghost: Phaser.GameObjects.Container,
    cardId: string,
    source: { x: number; y: number },
  ): Phaser.GameObjects.Container {
    ghost.setName(`discard-flight-ghost-${cardId}`);
    ghost.setPosition(source.x, source.y);
    ghost.setDepth(RISING_DISCARD_FLIGHT_DEPTH);
    ghost.disableInteractive();
    this.scene.add.existing(ghost);
    return ghost;
  }

  /**
   * The face-up texture for a discard pile's top card: the card's portrait,
   * or the side's back when the portrait texture is unavailable (a headless
   * or partially-loaded run — the pile then degrades to a back, never
   * Phaser's `__MISSING` placeholder).
   */
  private resolveDiscardTopTexture(cardId: string, side: 'spirit' | 'adversary'): string {
    const key = portraitTextureKey(cardId, side);
    if (this.scene.textures.exists(key)) {
      return key;
    }
    return deckBackKey(side === 'spirit' ? 'player' : 'adversary');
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
   * **stacks**, from `state.board` per-slot occupancy.
   *
   * A side's stack is painted as a **centred fan** (RISE-0MW18QHGM008WCZG):
   * every member is drawn bottom → top, and the members form the centred row of
   * the core hand layout, so an odd depth keeps its middle member on the slot
   * centre (upright) with the outer pairs fanned equal and opposite, while an
   * even depth fans symmetrically either side. Each member tilts by
   * {@link stackFanSpreads}' proportional-to-offset rule, so the stack reads as
   * overlapping cards and every covered member's top-left strength badge stays
   * readable. The **top of the stack** — its last member in the play order the
   * rules apply — is the card the resolution/undo lookups resolve to. Every
   * member, the top card included, badges its own strength; the stack's summed
   * total and depth read from the tooltip's stack summary and the face-off
   * panel (`RISE-0MW122SOF006HFB7`).
   *
   * **At-rest z-order contract (RISE-0MWBXMJXW0089NDF):** the board paints
   * slots **left → right** and, inside each slot, a side's stack
   * bottom → top (the fan's index order — see {@link stackFanSpreads}). No
   * board card is given an explicit depth, so every at-rest board card sits on
   * the shared Phaser default depth `0` and the **display-list (paint) order
   * is the z-order**: a card to the right — within a fan or in a rightward
   * slot — is painted later and renders at or above the card to its left. That
   * is deliberate and pinned by tests; a repaint that re-adds sprites in a
   * different order silently flips which overlap wins, which is exactly what
   * the pins turn into a failing test. The one exception is the
   * presentation-only hover raise ({@link raiseCard}), which pops a covered
   * member to the front while the pointer holds it and restores its exact
   * resting fan transform on leave.
   */
  private rebuildBoard(): void {
    this.clearBoard();
    // A rebuild repaints every badge from state, so the duel's transient
    // mid-animation strengths no longer apply.
    this.duelCardStrength.clear();
    this.rebuildBoardSlotRects();

    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const centre = this.boardSlotPosition(slot);
      this.paintBoardStack(slot, centre, 'player');
      this.paintBoardStack(slot, centre, 'adversary');
      // The span is painted once per slot, after both stacks, so it reads the
      // same occupants the player sees (parent AC1/AC4).
      this.paintSlotYearSpan(slot);
    }
  }

  /**
   * Paint slot `slot`'s year-span label on the **empty half** of the slot, or
   * paint nothing when the slot is empty (`RISE-0MX0I5F5N009L4KR`).
   *
   * The text is the shared formatter's answer for the slot's running adult
   * intersection ({@link slotAdultWindowSpan} → {@link formatSlotYearSpanLabel});
   * the renderer never re-derives the years (parent AC2) and the formatter's
   * empty string is the "nothing to show" case, so an empty slot is untouched
   * (parent AC3).
   *
   * The label is a plain text overlay (producer Q1 = A): a large bold face, a
   * dark outline for contrast and never a coloured band. Its half comes from
   * {@link slotYearSpanLabelSide}: the adversary half above the centre line when
   * the player's stack is there, the player half below it when only the
   * adversary's is, and the adversary half for a contested slot — so the large
   * span never covers the player's own cards (producer review 2026-12-14). It is
   * tracked in {@link boardYearSpans} so {@link clearBoard} can destroy it with
   * the board it annotates.
   */
  private paintSlotYearSpan(slot: number): void {
    const side = slotYearSpanLabelSide(this.state.board, slot);
    if (side === null) return;
    const label = formatSlotYearSpanLabel(slotAdultWindowSpan(this.state.board, slot));
    if (label === '') return;

    const centre = this.boardSlotPosition(slot);
    const text = this.scene.add
      .text(centre.x, this.slotYearSpanY(centre.y, side), label, {
        fontSize: `${RISING_SLOT_YEAR_SPAN_FONT_SIZE}px`,
        fontStyle: 'bold',
        color: RISING_SLOT_YEAR_SPAN_COLOUR,
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5, 0.5);
    text.setStroke(RISING_SLOT_YEAR_SPAN_STROKE_COLOUR, RISING_SLOT_YEAR_SPAN_STROKE_WIDTH);
    text.setDepth(RISING_SLOT_YEAR_SPAN_DEPTH);
    text.setName(`${RISING_SLOT_YEAR_SPAN_NAME_PREFIX}-${slot}`);
    text.setData('slotIndex', slot);
    text.setData('spanSide', side);
    this.boardYearSpans.push(text);
  }

  /**
   * The y a slot's year-span label is centred on: the centre of the slot half
   * named by `side`, a quarter of a card face either side of the slot's centre
   * line ({@link RISING_SLOT_YEAR_SPAN_SIDE_OFFSET}).
   *
   * Derived from the resolved slot centre and the card face, never an absolute
   * pixel position, so a re-sized or re-themed layout keeps the label centred
   * in the slot's empty half.
   */
  private slotYearSpanY(centreY: number, side: SlotYearSpanSide): number {
    return side === 'player'
      ? centreY + RISING_SLOT_YEAR_SPAN_SIDE_OFFSET
      : centreY - RISING_SLOT_YEAR_SPAN_SIDE_OFFSET;
  }

  /**
   * Paint one side's stack at a slot as a fan of card faces.
   *
   * The members are added to the scene **by index — bottom → top** — with no
   * explicit depth, so the fan's at-rest z-order is the display-list (paint)
   * order: index ascending = left → right = back → front, the top member
   * (index `depth − 1`, the rightmost) painted last (the at-rest z-order
   * contract, RISE-0MWBXMJXW0089NDF; the hover raise is its one exception and
   * is handled by {@link raiseCard}, not here).
   *
   * **A slot-bound moment joins the fan as a card face** (RISE-0MX2DW63R0026YEP):
   * the side's own moment paints through `renderMomentFace('board', …)` at the
   * same side offset as the figures (`centre.y ± RISING_BOARD_CARD_OFFSET`) and
   * takes the top fan position (index `depth`, rightmost, painted last) so it
   * reads as a card standing on the slot rather than a detached attachment
   * chip, and the figures keep their stack order and relative z-order. A slot
   * holding only a moment paints that single upright card. Each character face
   * paints the moment's contribution to **that** figure as an adjacent bonus
   * icon, read from the rules-layer aura
   * ({@link slotMomentContributionForFigure} — never re-derived here); the
   * character's own strength badge keeps its own value.
   *
   * The stack's **tooltip summary** — the depth, the summed strength and the
   * representative year — is read through the state's stack accessors, so the
   * renderer never re-derives a total (epic AC3). No badge on the face paints
   * that total and no `×N` count pill is drawn (`RISE-0MW122SOF006HFB7`).
   */
  private paintBoardStack(
    slot: number,
    centre: { x: number; y: number },
    side: BoardSide,
  ): void {
    const depth = stackDepth(this.state.board, slot, side);
    const slotMomentIdForSide = slotMomentId(this.state.board[slot]!, side);
    const slotMoment =
      slotMomentIdForSide === undefined ? undefined : findMomentById(slotMomentIdForSide);
    if (depth === 0 && !slotMoment) return;

    // The moment joins the fan as its top card, so the fan spreads across the
    // character depth plus that card's slot.
    const fanDepth = depth + (slotMoment ? 1 : 0);
    const spreads = stackFanSpreads(fanDepth, { budget: this.stackFanBudget() });
    const totalStrength = stackStrength(this.state.board, slot, side);
    const y = centre.y + (side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET);
    const stackSummary =
      depth > 1
        ? this.boardStackSummary(
            slot,
            side,
            totalStrength,
            stackRepresentativeDeathYear(this.state.board, slot, side),
          )
        : undefined;

    const members = stackMembers(this.state.board, slot, side);
    members.forEach((member, index) => {
      const cardId =
        side === 'player'
          ? (member as SpiritPlacement).spiritId
          : (member as AdversaryPlacement).adversaryId;
      // The card's own strength as the board holds it: attrition damage is read
      // through the shared helper, so a damaged card's badge shows the reduced
      // value (RISE-0MVXY8JUX004RBAK).
      const authored = side === 'player'
        ? this.rosterById.get(cardId)?.strength
        : this.adversaryById.get(cardId)?.strength;
      const strengthReduction = member.strengthReduction;
      const effective = cardBadgeStrength(authored ?? 0, strengthReduction);
      // The bonus icon reads the rules-layer aura for this specific character
      // (allied `+value`, the key figure's doubled printed strength, or a
      // named enemy's `−value`), never a re-derived copy of the moment's own
      // value (RISE-0MX2DW63R0026YEP AC1/AC2).
      const contribution = slotMomentContributionForFigure(this.state, slot, side, cardId);
      const surfacing: FaceSurfacingOptions = {
        ...(authored === undefined ? {} : { strength: effective }),
        ...(strengthReduction === undefined ? {} : { strengthReduction }),
        // The figure tooltip carries the slot's moment details on its own side
        // (RISE-0MWTXTO86004BKXJ); the moment face itself is a slot card now.
        ...(slotMomentIdForSide === undefined ? {} : { momentId: slotMomentIdForSide }),
        ...(contribution === null ? {} : { momentBonus: contribution.value }),
        // Every member — the top card included — shows its **own** strength
        // (RISE-0MW122SOF006HFB7 AC1); only the tooltip carries the stack
        // summary, so the summed total stays discoverable (AC4).
        ...(stackSummary ? { stackSummary } : {}),
      };

      let sprite: Phaser.GameObjects.Container | undefined;
      if (side === 'player') {
        const spirit = this.rosterById.get(cardId);
        if (spirit) sprite = this.renderSpiritFace('board', spirit, surfacing);
      } else {
        const adversary = this.adversaryById.get(cardId);
        if (adversary) sprite = this.renderAdversaryFace(adversary, surfacing);
      }
      if (!sprite) return;

      const spread = spreads[index] ?? { offset: 0, angle: 0 };
      sprite.setPosition(centre.x + spread.offset, y);
      // Tilt each member by the centred fan rule (the outer pairs lean equal
      // and opposite; an odd depth's middle member is upright on the slot
      // centre) so the pile reads as a fanned stack (RISE-0MW18QHGM008WCZG).
      sprite.setRotation(spread.angle);
      sprite.setData('boardSide', side);
      sprite.setData('boardSlot', slot);
      sprite.setData('cardId', cardId);
      sprite.setData('stackIndex', index);
      sprite.setData('stackDepth', fanDepth);
      this.scene.add.existing(sprite);
      this.boardSprites.push({ side, slotIndex: slot, cardId, sprite });
    });

    // The slot-bound moment is one of the slot's card faces: painted in the
    // remaining top fan position, at the same side offset and with the same
    // no-explicit-depth z-order (painted last, so topmost and rightmost).
    if (slotMoment) {
      const sprite = this.renderMomentFace('board', slotMoment);
      const spread = spreads[depth] ?? { offset: 0, angle: 0 };
      sprite.setPosition(centre.x + spread.offset, y);
      sprite.setRotation(spread.angle);
      sprite.setData('boardSide', side);
      sprite.setData('boardSlot', slot);
      sprite.setData('cardId', slotMoment.id);
      sprite.setData('stackIndex', depth);
      sprite.setData('stackDepth', fanDepth);
      this.scene.add.existing(sprite);
      this.boardSprites.push({ side, slotIndex: slot, cardId: slotMoment.id, sprite });
    }
  }

  /**
   * The stack read-out a board card's tooltip carries: every member's name and
   * own effective strength, plus the summed total and representative year the
   * stack accessors supplied.
   *
   * This is where a stack's summed strength stays discoverable now that no card
   * **face** paints it (`RISE-0MW122SOF006HFB7` AC4).
   */
  private boardStackSummary(
    slot: number,
    side: BoardSide,
    totalStrength: number,
    representativeDeathYear: number | null,
  ): CardStackSummary {
    const summaryMembers: CardStackSummaryMember[] = [];
    if (side === 'player') {
      for (const member of stackMembers(this.state.board, slot, 'player')) {
        const spirit = this.rosterById.get(member.spiritId);
        if (spirit) {
          const damage = member.strengthReduction;
          summaryMembers.push({
            name: spirit.name,
            strength: cardBadgeStrength(spirit.strength, damage),
            ...(damage === undefined || damage <= 0 ? {} : { strengthReduction: damage }),
          });
        }
      }
    } else {
      for (const member of stackMembers(this.state.board, slot, 'adversary')) {
        const adversary = this.adversaryById.get(member.adversaryId);
        if (adversary) {
          const damage = member.strengthReduction;
          summaryMembers.push({
            name: adversary.name,
            strength: cardBadgeStrength(adversary.strength, damage),
            ...(damage === undefined || damage <= 0 ? {} : { strengthReduction: damage }),
          });
        }
      }
    }
    return {
      members: summaryMembers,
      totalStrength,
      representativeDeathYear,
    };
  }

  /**
   * The horizontal budget a board stack's fan may spend — derived from the
   * inter-card gap of the resolved board band, so a re-spread or re-themed
   * board recalculates the budget rather than inheriting the shipped one
   * (RISE-0MVWVW3J8003QBCX AC3).
   */
  private stackFanBudget(): number {
    return boardSlotFanBudget(this.layout.board, BOARD_SLOT_COUNT);
  }

  /**
   * Rebuild the visible board-slot placeholders (one per shared slot).
   *
   * The placeholders sit behind the two cards of each slot and are never made
   * interactive, so they cannot swallow input intended for a card or a drop.
   *
   * Rebuilding tears down **both** above-card treatments
   * ({@link clearBoardSlotRects}); the turn controller re-applies the current
   * legality set through {@link setBoardSlotHighlights} from `reapplySelection`
   * after a repaint, so a rebuild never leaves a stale glow or chevron behind.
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
   * The year-span labels painted on occupied slots, in slot-index order
   * (`RISE-0MX0I5F5N009L4KR`).
   *
   * Exposed beside {@link getBoardSlotRects} so a test can assert a label's
   * presence, text, depth and bounds without reading pixels. Returns a copy:
   * emptying it never detaches the renderer's list. An empty slot paints no
   * label, so the list holds only occupied slots' spans.
   */
  getBoardYearSpans(): readonly Phaser.GameObjects.Text[] {
    return [...this.boardYearSpans];
  }

  /**
   * The legal-target indications currently painted above the slots: the
   * per-side top-card glows (RISE-0MVWNYZBI002LA5P), then one chevron per
   * legal occupied slot (RISE-0MVWNZ21U003TK8S), in slot order.
   *
   * Exposed for tests and for the turn controller's presentation checks so the
   * marks can be asserted by presence, geometry and depth without reading
   * pixels. Returns a copy: emptying it never detaches the renderer's lists.
   */
  getBoardTargetIndicators(): readonly (
    | Phaser.GameObjects.Rectangle
    | Phaser.GameObjects.Polygon
  )[] {
    return [...this.boardTargetGlows, ...this.boardTargetChevrons];
  }

  /**
   * Outline the player board stack at `slotIndex` as the **selected** stack
   * awaiting a move target, or clear the outline when `null`.
   *
   * This is the selection presentation only — the selected slot and its legal
   * targets live in the turn controller, so the outline can never disagree
   * with the move the next tap or drop would perform
   * (RISE-0MWKKHOJD006J5JW). A repaint destroys the outline with the board
   * placeholders; the controller re-applies it from {@link reapplySelection}.
   */
  setBoardStackSelection(slotIndex: number | null): void {
    this.clearBoardStackSelection();
    if (slotIndex === null) return;
    const position = this.boardSlotPosition(slotIndex);
    const outline = this.scene.add.rectangle(
      position.x,
      position.y,
      RISING_CARD_W + RISING_SLOT_TARGET_GLOW_MARGIN * 2,
      RISING_CARD_H + RISING_SLOT_TARGET_GLOW_MARGIN * 2,
      RISING_SLOT_TARGET_GLOW_FILL_COLOR,
      RISING_SLOT_TARGET_GLOW_FILL_ALPHA,
    );
    outline.setStrokeStyle(
      RISING_SLOT_TARGET_GLOW_STROKE_WIDTH,
      RISING_SLOT_TARGET_GLOW_STROKE_COLOR,
      1,
    );
    // Above the card faces so the selected stack reads as picked up, below the
    // drag flight depth so a drag still renders on top.
    outline.setDepth(RISING_SLOT_TARGET_CHEVRON_DEPTH);
    outline.setName('board-stack-selection');
    outline.setData('slotIndex', slotIndex);
    this.boardStackSelection = outline;
  }

  /** Withdraw the selected-stack outline. */
  clearBoardStackSelection(): void {
    this.boardStackSelection?.destroy();
    this.boardStackSelection = null;
  }

  /** The selected-stack outline currently painted, or `null`. */
  getBoardStackSelection(): Phaser.GameObjects.Rectangle | null {
    return this.boardStackSelection;
  }


  /**
   * Highlight the board slots that can legally accept the card being dragged
   * and clear every other highlight.
   *
   * Two treatments share this one entry point, so the legality source stays
   * single (the caller's `getValidDropSlots` set):
   *
   * - a legal **empty** slot keeps the shipped full-cell placeholder highlight
   *   ({@link applySlotHighlight});
   * - a legal slot that already holds cards gains an outline glow around the
   *   **top card of each side present** ({@link paintSlotTargetGlow}), drawn
   *   above the placeholder and below the card face, because a card covers most
   *   of its own cell highlight, plus one target chevron over the cell
   *   ({@link paintSlotTargetChevron}) drawn above the card faces.
   *
   * Passing an empty list withdraws every treatment.
   */
  setBoardSlotHighlights(validSlots: readonly number[]): void {
    const valid = new Set(validSlots);
    this.boardSlotRects.forEach((rect, index) => {
      this.applySlotHighlight(rect, valid.has(index));
    });
    this.paintBoardTargetGlows(valid);
    this.paintBoardTargetChevrons(valid);
  }

  /**
   * Withdraw **every** legal-target treatment through the single entry point:
   * the empty-slot full-cell highlight and the occupied-slot above-card glow
   * plus chevron. Called from deselect, drag end, a play and every repaint, so no
   * stale mark survives an event.
   */
  clearBoardSlotHighlights(): void {
    this.setBoardSlotHighlights([]);
  }

  /**
   * Paint the grouped highlight for the hand's current multi-card selection
   * (RISE-0MVSRUFHX004YPO6, parent AC5).
   *
   * One source of truth for the selection presentation: every selected card is
   * raised out of the hand row by `lift`, gets a gold outline and a soft wash
   * **behind** its face, and — once two or more cards are selected — a
   * `N selected` read-out appears above the row. Passing an empty list clears
   * the group and returns every card to its resting row position.
   *
   * Presentation only: the selection itself (and its legality) lives in the
   * turn controller, so the highlight can never disagree with the play the
   * rules validate.
   *
   * @param handIndexes The selected hand positions, in hand order.
   * @param lift        Distance (px) to raise each selected card by.
   */
  setHandSelection(handIndexes: readonly number[], lift = 0): void {
    this.clearHandSelection();
    const sprites = this.handView.getSprites() as Array<
      Phaser.GameObjects.GameObject &
        Phaser.GameObjects.Components.Transform &
        Phaser.GameObjects.Components.Depth
    >;
    const selected = [...new Set(handIndexes)].filter(
      (index) => index >= 0 && index < sprites.length,
    );

    // Return every card to its resting row position first, so deselecting a
    // card (or clearing the group) always drops it back down.
    sprites.forEach((sprite, index) => {
      const base = this.handView.getBasePosition(index);
      if (base) {
        sprite.x = base.x;
        sprite.y = base.y;
      }
    });
    if (selected.length === 0) return;

    for (const index of selected) {
      const sprite = sprites[index];
      const base = this.handView.getBasePosition(index);
      if (!sprite || !base) continue;

      const highlight = this.scene.add.rectangle(
        base.x,
        base.y - lift,
        RISING_CARD_W + 8,
        RISING_CARD_H + 8,
        RISING_HAND_SELECTION_COLOUR,
        RISING_HAND_SELECTION_ALPHA,
      );
      highlight.setStrokeStyle(3, RISING_HAND_SELECTION_COLOUR, 1);
      const rounded = highlight as unknown as { setRounded?: (radius: number) => void };
      if (typeof rounded.setRounded === 'function') {
        rounded.setRounded(10);
      }
      highlight.setName(`hand-selection-highlight-${sprite.name}`);
      highlight.setDepth(sprite.depth - 0.4);
      this.handSelectionHighlights.push(highlight);

      sprite.y = base.y - lift;
    }

    if (selected.length > 1) {
      const label = this.scene.add
        .text(this.layout.hand.center.x, this.layout.hand.center.y - RISING_CARD_H / 2 - 16, '', {
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#f5c542',
          fontFamily: FONT_FAMILY,
        })
        .setOrigin(0.5, 0.5)
        .setName('hand-selection-count');
      label.setText(`${selected.length} selected`);
      this.handSelectionCountText = label;
    }
  }

  /** Clear the grouped hand selection and its count read-out. */
  clearHandSelection(): void {
    for (const highlight of this.handSelectionHighlights) {
      highlight.destroy();
    }
    this.handSelectionHighlights = [];
    this.handSelectionCountText?.destroy();
    this.handSelectionCountText = null;
  }

  /** The grouped hand-selection highlights, in selection order. */
  getHandSelectionHighlights(): readonly Phaser.GameObjects.Rectangle[] {
    return [...this.handSelectionHighlights];
  }

  /**
   * Paint the retire-selection affordance around a whole timeline stack
   * (RISE-0MWKLL30H008RCHX).
   *
   * One cyan ring per member of the player's stack at `slotIndex`, drawn above
   * each card so the whole selected stack — including the members covered by
   * the top card — reads as one group. The ring is deliberately distinct from
   * the hand selection's warm gold and from the green legal-drop highlight, so
   * the player can tell a selected timeline stack from a selected hand card and
   * from a drop target at a glance. Passing `null` withdraws the rings.
   *
   * Presentation only: the selection and its legality live in the turn
   * controller, so the affordance can never disagree with the retire the rules
   * validate.
   *
   * @param slotIndex The selected slot, or `null` to clear the selection.
   */
  setTimelineSelection(slotIndex: number | null): void {
    this.clearTimelineSelectionPaint();
    this.timelineSelectionSlot = slotIndex;
    if (slotIndex === null) return;

    for (const card of this.findBoardStack('player', slotIndex)) {
      // A slot-bound moment is a card in the fan but not a retire-eligible
      // stack member (it stays on the slot inert), so it takes no retire ring.
      const cardId = card.getData('cardId');
      if (typeof cardId === 'string' && isMomentId(cardId)) continue;
      const ring = this.scene.add.rectangle(
        card.x,
        card.y,
        RISING_CARD_W + 8,
        RISING_CARD_H + 8,
        RISING_TIMELINE_SELECTION_COLOUR,
        RISING_TIMELINE_SELECTION_ALPHA,
      );
      ring.setStrokeStyle(
        RISING_TIMELINE_SELECTION_STROKE_WIDTH,
        RISING_TIMELINE_SELECTION_COLOUR,
        1,
      );
      const rounded = ring as unknown as { setRounded?: (radius: number) => void };
      if (typeof rounded.setRounded === 'function') {
        rounded.setRounded(10);
      }
      ring.setName(`timeline-selection-highlight-${card.name}`);
      ring.setData('slotIndex', slotIndex);
      // Above the card so the ring is not clipped by a fanned member's face,
      // but still well below the hand band and every transient overlay.
      ring.setDepth(card.depth + 0.4);
      this.timelineSelectionHighlights.push(ring);
    }
  }

  /** The slot index painted as the retire selection, or `null` when none is. */
  getTimelineSelectionSlot(): number | null {
    return this.timelineSelectionSlot;
  }

  /** The retire-selection rings currently painted, in stack order. */
  getTimelineSelectionHighlights(): readonly Phaser.GameObjects.Rectangle[] {
    return [...this.timelineSelectionHighlights];
  }

  /** Destroy the painted retire-selection rings without touching the slot. */
  private clearTimelineSelectionPaint(): void {
    for (const ring of this.timelineSelectionHighlights) {
      ring.destroy();
    }
    this.timelineSelectionHighlights = [];
  }

  /**
   * Paint the compatibility highlight behind every hand card compatible with
   * the whole current selection (RISE-0MWBXAM3N004S0ZJ AC1–AC4).
   *
   * A semi-transparent variant of the selection highlight — same gold hue and
   * rounded outline, lower alpha (`RISING_HAND_COMPATIBLE_ALPHA`) and a
   * lighter stroke — so a compatible card reads as placeable with the selection
   * without being mistaken for another selected card (AC3). The set is decided
   * by the controller from the coexistence rules' single overlap helper; this
   * method only paints the indexes it is given and never overdraws a selected
   * card. Passing an empty list clears every compatibility highlight.
   *
   * Presentation only: no placement legality, state or save data is touched
   * (AC5).
   *
   * @param handIndexes The compatible hand positions, in hand order.
   */
  setCompatibleHandHighlight(handIndexes: readonly number[]): void {
    this.clearCompatibleHandHighlight();
    const sprites = this.handView.getSprites() as Array<
      Phaser.GameObjects.GameObject &
        Phaser.GameObjects.Components.Transform &
        Phaser.GameObjects.Components.Depth
    >;
    for (const index of handIndexes) {
      const sprite = sprites[index];
      const base = this.handView.getBasePosition(index);
      if (!sprite || !base) continue;

      const highlight = this.scene.add.rectangle(
        base.x,
        base.y,
        RISING_CARD_W + 8,
        RISING_CARD_H + 8,
        RISING_HAND_SELECTION_COLOUR,
        RISING_HAND_COMPATIBLE_ALPHA,
      );
      highlight.setStrokeStyle(2, RISING_HAND_SELECTION_COLOUR, 0.7);
      const rounded = highlight as unknown as { setRounded?: (radius: number) => void };
      if (typeof rounded.setRounded === 'function') {
        rounded.setRounded(10);
      }
      highlight.setName(`hand-compatible-highlight-${sprite.name}`);
      highlight.setDepth(sprite.depth - 0.4);
      this.compatibleHandHighlights.push(highlight);
    }
  }

  /** Clear every painted compatibility highlight. */
  clearCompatibleHandHighlight(): void {
    for (const highlight of this.compatibleHandHighlights) {
      highlight.destroy();
    }
    this.compatibleHandHighlights = [];
  }

  /** The current compatibility highlights, in hand order. */
  getCompatibleHandHighlights(): readonly Phaser.GameObjects.Rectangle[] {
    return [...this.compatibleHandHighlights];
  }

  /**
   * Paint the per-slot face-off marker on a surviving (winning) board card.
   *
   * Called after a face-off resolution repaints the board; the marker is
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
   * support), a divider marking the contest, a highlight behind
   * the winning side's strength and a `+N VP` badge for the award. A **drawn**
   * battle (an exact-strength tie) has no winning side, so it highlights
   * neither and shows the {@link RISING_TIE_LABEL} instead of a VP badge —
   * both tied cards left and nobody scored (RISE-0MVRMID1B0098HAY). Each side
   * that received **support** additionally gets a compact read-out line
   * (`+contribution (helper+strengths)`) taken straight from the record's
   * support bonus — the renderer never re-derives the support
   * arithmetic (parent AC5). The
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
    // `outcome` is the branch key (RISE-0MVRMID1B0098HAY): a **drawn** battle
    // has no winning side, so it highlights neither side and shows no VP —
    // the panel says `DRAWN` instead.
    const tie = battle.outcome === 'tie';
    const winner: BoardSide | null = tie ? null : battle.outcome;
    const gainedVp = winner === 'adversary' ? battle.adversaryVp : winner === 'player' ? battle.playerVp : 0;
    const slot = battle.slotIndex;
    // Damage read-out (RISE-0MWKP0SOS003607R): the panel states what **each**
    // side took and the strength the exchange left it with, straight from the
    // resolver's simultaneous exchange record, so the renderer derives nothing —
    // a surviving card is the only one on screen that shows the cost, and under
    // `instantFaceOff` it leaves the board before its reduced badge can be read
    // at all. The losing side is shown too, because both sides deal and take
    // damage on a win and on a loss alike.
    const highlightSide: BoardSide | null = tie ? null : winner;
    const highlightExchange =
      highlightSide === null ? undefined : battle.exchange?.[highlightSide];
    const playerExchange = battle.exchange?.player;
    const adversaryExchange = battle.exchange?.adversary;
    // The damage each side **took** (`-N STR`), on both rows because both sides
    // deal and take damage. The **survivor's** reduced strength (`3 → 1`) is
    // shown on the winning row; the losing contested stack leaves wholesale, so
    // its row keeps the contest total that decided the slot.
    const playerDamage = formatDamageReadout(playerExchange);
    const adversaryDamage = formatDamageReadout(adversaryExchange);
    const playerStrengthValue = formatExchangeStrength(
      battle.playerTotal,
      highlightSide === 'player' ? playerExchange : undefined,
    );
    const adversaryStrengthValue = formatExchangeStrength(
      battle.adversaryTotal,
      highlightSide === 'adversary' ? adversaryExchange : undefined,
    );
    // A side whose contested stack the exchange removed entirely is shown as a
    // wiped victor even though it still won the totals comparison.
    const highlightMembers =
      highlightSide === 'player'
        ? battle.playerMembers
        : highlightSide === 'adversary'
          ? battle.adversaryMembers
          : [];
    const wiped =
      highlightSide !== null
      && highlightMembers.length > 0
      && highlightMembers.every((member) =>
        highlightExchange?.absorbed.some(
          (entry) =>
            entry.removed
            && entry.slotIndex === slot
            && entry.cardId === member.cardId
            && entry.stackIndex === member.stackIndex,
        ),
      );

    const container = this.scene.add.container(centre.x, centre.y);
    container.setName(`face-off-indicator-${slot}`);
    // The `WON`/`LOST`/`DRAWN` read-out is a result marker: above the arena
    // backdrop and row cards so a draw's panel stays readable while the stage
    // is up (RISE-0MX0HVOMS0079JFA AC2).
    container.setDepth(RISING_FACE_OFF_RESULT_DEPTH);
    container.setData('faceOff', {
      won: !tie,
      tie,
      wiped,
      gainedVp,
      slotIndex: slot,
    });

    const backdrop = this.scene.add.rectangle(
      0,
      0,
      RISING_CARD_W,
      108,
      RISING_FACE_OFF_BACKDROP_COLOR,
      0.85,
    );
    backdrop.setName(`face-off-backdrop-${slot}`);
    container.add(backdrop);

    const adversaryStrength = this.scene.add
      .text(
        0,
        -26,
        adversaryStrengthValue,
        {
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#ff8888',
          fontFamily: FONT_FAMILY,
        },
      )
      .setOrigin(0.5);
    adversaryStrength.setName(`face-off-adversary-strength-${slot}`);
    container.add(adversaryStrength);

    // Each side's **member count** rides beside its total (parent AC5): a
    // stacked side's total is a sum, so the panel states how many cards make
    // it. Straight from the record's membership — never re-derived.
    const adversaryCount = this.scene.add
      .text(40, -26, formatStackCountLabel(battle.adversaryMembers.length), {
        fontSize: '11px',
        color: '#c9b9a0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    adversaryCount.setName(`face-off-adversary-count-${slot}`);
    container.add(adversaryCount);

    const divider = this.scene.add.rectangle(0, 0, 48, 2, RISING_FACE_OFF_DIVIDER_COLOR);
    divider.setName(`face-off-divider-${slot}`);
    container.add(divider);

    // Supporting actors' read-out (parent AC5): one line per side, naming the
    // eligible helpers' base strengths and the side's support bonus, sourced
    // straight from the record — the renderer never re-derives the support
    // arithmetic. Painted just inside the backdrop edge so the compact panel
    // carries the contribution without crowding the totals.
    const adversarySupport = this.scene.add
      .text(0, -44, formatSupportReadOut(battle.adversarySupport), {
        fontSize: '11px',
        color: '#c9b9a0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    adversarySupport.setName(`face-off-adversary-support-${slot}`);
    container.add(adversarySupport);

    const playerSupport = this.scene.add
      .text(0, 44, formatSupportReadOut(battle.playerSupport), {
        fontSize: '11px',
        color: '#c9b9a0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    playerSupport.setName(`face-off-player-support-${slot}`);
    container.add(playerSupport);

    const playerStrength = this.scene.add
      .text(
        0,
        26,
        playerStrengthValue,
        {
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#88ff88',
          fontFamily: FONT_FAMILY,
        },
      )
      .setOrigin(0.5);
    playerStrength.setName(`face-off-player-strength-${slot}`);
    container.add(playerStrength);

    const playerCount = this.scene.add
      .text(40, 26, formatStackCountLabel(battle.playerMembers.length), {
        fontSize: '11px',
        color: '#c9b9a0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    playerCount.setName(`face-off-player-count-${slot}`);
    container.add(playerCount);

    // Highlight behind the winning side's strength (AC1 winner highlight).
    // A **drawn** battle has no winning side, so the highlight is painted out
    // of the way and hidden rather than being pinned on one of the two tied
    // sides (RISE-0MVRMID1B0098HAY) — except an attrition **wipe**, where the
    // record still names the side that won the contest (AC5).
    const highlightY =
      highlightSide === 'player' ? 26 : highlightSide === 'adversary' ? -26 : 0;
    const winnerHighlight = this.scene.add.rectangle(
      0,
      highlightY,
      56,
      24,
      RISING_FACE_OFF_WINNER_COLOR,
      highlightSide === null ? 0 : 0.35,
    );
    winnerHighlight.setName(`face-off-winner-highlight-${slot}`);
    if (highlightSide === null) winnerHighlight.setVisible(false);
    container.add(winnerHighlight);

    // The award badge: the winning side's `+N VP`, or `DRAWN` — with no points
    // — when neither side scored. An attrition wipe says `WIPED` instead: it
    // scores nothing either, but it is not a level contest (AC5).
    const badgeY = highlightSide === 'player' ? 56 : highlightSide === 'adversary' ? -56 : 0;
    const vpBadge = this.scene.add
      .text(
        0,
        badgeY,
        tie ? (wiped ? RISING_WIPE_LABEL : RISING_TIE_LABEL) : `+${gainedVp} VP`,
        {
          fontSize: '13px',
          fontStyle: 'bold',
          color: tie ? (wiped ? '#ff9d5c' : '#c9b9a0') : '#f5c542',
          fontFamily: FONT_FAMILY,
        },
      )
      .setOrigin(0.5);
    vpBadge.setName(`face-off-vp-badge-${slot}`);
    container.add(vpBadge);

    // The damage **each side took**, on that side's own row — mirroring the
    // member count on the other side of the row's total. Painted only for a
    // side the exchange actually cost points, so a damage-free panel gains no
    // object and stays byte-identical.
    const damageText = (readout: string, y: number, name: string): Phaser.GameObjects.Text | undefined => {
      if (readout === '') {
        return undefined;
      }
      const text = this.scene.add
        .text(-40, y, readout, {
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#ff9d5c',
          fontFamily: FONT_FAMILY,
        })
        .setOrigin(0.5);
      text.setName(name);
      container.add(text);
      return text;
    };
    const adversaryDamageText = damageText(
      adversaryDamage,
      -26,
      `face-off-adversary-damage-${slot}`,
    );
    const playerDamageText = damageText(
      playerDamage,
      26,
      `face-off-player-damage-${slot}`,
    );

    const view: FaceOffIndicationView = {
      slotIndex: slot,
      container,
      playerStrength,
      adversaryStrength,
      playerCountText: playerCount,
      adversaryCountText: adversaryCount,
      playerSupportText: playerSupport,
      adversarySupportText: adversarySupport,
      divider,
      winnerHighlight,
      vpBadge,
      ...(playerDamageText ? { playerDamageText } : {}),
      ...(adversaryDamageText ? { adversaryDamageText } : {}),
    };
    this.faceOffIndications.set(slot, view);
    return view;
  }

  /**
   * Paint a compact `AUTO WIN +N VP` badge on an unopposed slot.
   *
   * Paints a side-coloured `AUTO WIN` label with the winning card's own
   * strength as the `+N VP` badge. The badge is tracked in the same
   * indications map as the face-off panels, so it clears with
   * {@link clearFaceOffIndications} when the previewed resolution settles (no
   * lingering sprites). Presentation only — the rules state was settled by the
   * controller before this runs.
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
   * Paint a visible slot-0 both-card VP indication (`progressiveFaceOff`, AC1).
   *
   * A slot-0 resolution scores the winner for **both** cards, so this panel is
   * deliberately distinct from a normal face-off indication: a cyan backdrop, a
   * `BOTH CARDS` caption and the winner's own-card `+N VP` award. Presentation
   * only — it is driven by the rules-computed `ownStrengthVp` / step data and
   * never mutates state.
   *
   * @returns the painted view, or `undefined` when the slot centre is missing.
   */
  showBothCardVpIndication(
    slotIndex: number,
    side: BoardSide,
    ownStrengthVp: number,
  ): BothCardVpIndicationView | undefined {
    const centre = this.boardSlotPosition(slotIndex);
    const container = this.scene.add.container(centre.x, centre.y);
    container.setName(`both-card-vp-indicator-${slotIndex}`);
    container.setDepth(RISING_FACE_OFF_DEPTH);
    container.setData('bothCardVp', {
      won: true,
      gainedVp: ownStrengthVp,
      slotIndex,
      side,
    });

    const backdrop = this.scene.add.rectangle(
      0,
      0,
      104,
      46,
      RISING_BOTH_CARD_VP_COLOUR,
      0.24,
    );
    backdrop.setName(`both-card-vp-backdrop-${slotIndex}`);
    container.add(backdrop);

    const label = this.scene.add
      .text(0, -10, RISING_BOTH_CARD_VP_LABEL, {
        fontSize: '11px',
        fontStyle: 'bold',
        color: side === 'player' ? '#88ff88' : '#ff8888',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    label.setName(`both-card-vp-label-${slotIndex}`);
    container.add(label);

    const vpBadge = this.scene.add
      .text(0, 12, `+${ownStrengthVp} VP`, {
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#7ad7f0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    vpBadge.setName(`both-card-vp-badge-${slotIndex}`);
    container.add(vpBadge);

    const view: BothCardVpIndicationView = {
      slotIndex,
      side,
      container,
      label,
      vpBadge,
    };
    this.bothCardVpIndications.set(slotIndex, view);
    return view;
  }

  /** The painted slot-0 both-card VP indications, keyed by board slot (AC1). */
  getBothCardVpIndications(): ReadonlyMap<number, BothCardVpIndicationView> {
    return this.bothCardVpIndications;
  }

  /**
   * Paint the timeline-shift banner for a slot-0 conveyor shift (AC1).
   *
   * The cards themselves are slid towards the present by the animator (by the
   * whole leading gap); this banner names the movement so the lurch reads even
   * if a card's travel is hard to follow. A second call while a banner is live
   * replaces it (never stacks).
   */
  showTimelineShiftIndication(): TimelineShiftIndicationView {
    this.clearTimelineShiftIndication();
    const centre = this.boardSlotPosition(0);
    const container = this.scene.add.container(centre.x, centre.y - 96);
    container.setName('timeline-shift-indicator');
    container.setDepth(RISING_FACE_OFF_DEPTH);
    container.setData('timelineShift', { shifted: true });

    const backdrop = this.scene.add.rectangle(
      0,
      0,
      152,
      26,
      RISING_FACE_OFF_BACKDROP_COLOR,
      0.88,
    );
    backdrop.setName('timeline-shift-backdrop');
    container.add(backdrop);

    const label = this.scene.add
      .text(0, 0, RISING_TIMELINE_SHIFT_LABEL, {
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#7ad7f0',
        fontFamily: FONT_FAMILY,
      })
      .setOrigin(0.5);
    label.setName('timeline-shift-label');
    container.add(label);

    const view: TimelineShiftIndicationView = { container, label };
    this.timelineShiftIndication = view;
    return view;
  }

  /** The live timeline-shift banner, or `null` (AC1). */
  getTimelineShiftIndication(): TimelineShiftIndicationView | null {
    return this.timelineShiftIndication;
  }

  /** Remove the timeline-shift banner, if one is painted. */
  clearTimelineShiftIndication(): void {
    if (!this.timelineShiftIndication) return;
    this.timelineShiftIndication.container.destroy(true);
    this.timelineShiftIndication = null;
  }

  /**
   * Paint the dedicated **final-chance** banner (RISE-0MX1TBYQ4005NWI3 AC6).
   *
   * A neutral, persistent banner centred above the board naming whose single
   * final turn it is and that the match ends unless the wall is broken. It is
   * deliberately **not** the red illegal-move toast: nothing is rejected during
   * the final turn (Q3=B), so the banner must read as a warning of consequence,
   * not a refusal. A second call replaces the live banner (never stacks).
   */
  showFinalChanceIndication(copy: string): FinalChanceIndicationView {
    this.clearFinalChanceIndication();
    const centre = this.boardSlotPosition(2);
    const container = this.scene.add.container(centre.x, 96);
    container.setName('final-chance-indicator');
    container.setDepth(RISING_FACE_OFF_DEPTH);
    container.setData('finalChance', { pending: true });

    const backdrop = this.scene.add.rectangle(0, 0, 360, 30, RISING_FACE_OFF_BACKDROP_COLOR, 0.9);
    backdrop.setName('final-chance-backdrop');
    container.add(backdrop);

    const label = this.scene.add
      .text(0, 0, copy, {
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#f0d97a',
        fontFamily: FONT_FAMILY,
        align: 'center',
        wordWrap: { width: 348 },
      })
      .setOrigin(0.5);
    label.setName('final-chance-label');
    container.add(label);

    const view: FinalChanceIndicationView = { container, label };
    this.finalChanceIndication = view;
    return view;
  }

  /** The live final-chance banner, or `null`. */
  getFinalChanceIndication(): FinalChanceIndicationView | null {
    return this.finalChanceIndication;
  }

  /** Remove the final-chance banner, if one is painted. */
  clearFinalChanceIndication(): void {
    if (!this.finalChanceIndication) return;
    this.finalChanceIndication.container.destroy(true);
    this.finalChanceIndication = null;
  }

  /**
   * Remove every painted resolution indication (AC5: no lingering sprites once
   * the resolution presentation settles).
   *
   * Covers the end-of-round face-off / auto-win panels **and** the
   * `progressiveFaceOff` both-card and timeline-shift overlays, so a single
   * clear settles any resolution presentation.
   */
  clearFaceOffIndications(): void {
    for (const view of this.faceOffIndications.values()) {
      view.container.destroy(true);
    }
    this.faceOffIndications.clear();
    for (const view of this.bothCardVpIndications.values()) {
      view.container.destroy(true);
    }
    this.bothCardVpIndications.clear();
    this.clearTimelineShiftIndication();
  }

  /** The painted resolution indications, keyed by board slot. */
  getFaceOffIndications(): ReadonlyMap<number, FaceOffIndicationView | AutoWinIndicationView> {
    return this.faceOffIndications;
  }

  private clearBoard(): void {
    // A repaint destroys every face — figures, their adjacent bonus icons and
    // slot-bound moment cards — so no stale icon or moment card survives a
    // rebuild (RISE-0MX2DW63R0026YEP AC2), and the raise state is dropped with
    // them: the pointer path re-derives it on the next move (AC2).
    this.raisedCard = undefined;
    this.clearFaceOffIndications();
    // A repaint rebuilds every board sprite, so the retire rings must be
    // withdrawn with them; the controller re-applies a still-valid selection
    // through `reapplySelection` after the repaint (RISE-0MWKLL30H008RCHX).
    this.clearTimelineSelectionPaint();
    this.timelineSelectionSlot = null;
    this.clearBoardSlotRects();
    this.clearBoardYearSpans();
    for (const entry of this.boardSprites) {
      entry.sprite.destroy();
    }
    this.boardSprites = [];
  }

  private clearBoardSlotRects(): void {
    this.clearBoardTargetGlows();
    this.clearBoardTargetChevrons();
    // A rebuild destroys the selected-stack outline with the placeholders it
    // sat above; the controller repaints it from `reapplySelection`.
    this.clearBoardStackSelection();
    for (const rect of this.boardSlotRects) {
      rect.destroy();
    }
    this.boardSlotRects = [];
  }

  /**
   * Destroy every year-span label.
   *
   * Called from {@link clearBoard} so a repaint (or a scene teardown) destroys
   * the labels with the stacks they annotate. Without this teardown a rebuild
   * would stack a fresh label on the same slot every frame the board refreshes
   * (`RISE-0MX0I5F5N009L4KR` AC8).
   */
  private clearBoardYearSpans(): void {
    for (const label of this.boardYearSpans) {
      label.destroy();
    }
    this.boardYearSpans = [];
  }

  /**
   * Destroy every legal-target glow.
   *
   * Called at the start of each {@link setBoardSlotHighlights} pass (so a
   * restyle never stacks a second glow on the same card) and from
   * {@link clearBoardSlotRects} (so a board rebuild can never leave a glow
   * behind for a slot that no longer exists).
   */
  private clearBoardTargetGlows(): void {
    for (const glow of this.boardTargetGlows) {
      glow.destroy();
    }
    this.boardTargetGlows = [];
  }

  /**
   * Paint one glow per side present in every legal slot that already holds a
   * card — the above-card half of the legal-target guidance
   * (RISE-0MVWNYZBI002LA5P).
   */
  private paintBoardTargetGlows(valid: ReadonlySet<number>): void {
    this.clearBoardTargetGlows();
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (!valid.has(slot)) continue;
      for (const side of ['player', 'adversary'] as const) {
        this.paintSlotTargetGlow(slot, side);
      }
    }
  }

  /**
   * Paint the outline glow around the **top** card of one side at a slot.
   *
   * A no-op when that side holds no card there, so a legal **empty** slot keeps
   * only its cell highlight. The glow is centred on the top card (the last
   * member of a fan), carries its own named `RISING_SLOT_TARGET_GLOW_*` styling,
   * and sits between the placeholder and the card face
   * ({@link RISING_SLOT_TARGET_GLOW_DEPTH}) — it is never made interactive.
   */
  private paintSlotTargetGlow(slot: number, side: BoardSide): void {
    const top = this.findBoardCard(side, slot);
    if (!top) return;

    const glow = this.scene.add.rectangle(
      top.x,
      top.y,
      RISING_CARD_W + 2 * RISING_SLOT_TARGET_GLOW_MARGIN,
      RISING_CARD_H + 2 * RISING_SLOT_TARGET_GLOW_MARGIN,
      RISING_SLOT_TARGET_GLOW_FILL_COLOR,
      RISING_SLOT_TARGET_GLOW_FILL_ALPHA,
    );
    glow.setStrokeStyle(
      RISING_SLOT_TARGET_GLOW_STROKE_WIDTH,
      RISING_SLOT_TARGET_GLOW_STROKE_COLOR,
      1,
    );
    const rounded = glow as unknown as { setRounded?: (radius: number) => void };
    if (typeof rounded.setRounded === 'function') {
      rounded.setRounded(RISING_SLOT_RADIUS);
    }
    glow.setName(`board-slot-target-glow-${slot}-${side}`);
    // Follow the top card's tilt: the top member of a centred fan is one of the
    // outer (tilted) members, so an unrotated outline would no longer enclose
    // the face it marks (RISE-0MW18QHGM008WCZG).
    glow.setRotation((top as unknown as { rotation?: number }).rotation ?? 0);
    glow.setData('legalTarget', true);
    glow.setData('slotIndex', slot);
    glow.setData('targetSide', side);
    glow.setDepth(RISING_SLOT_TARGET_GLOW_DEPTH);
    this.boardTargetGlows.push(glow);
  }

  /**
   * Destroy every legal-target chevron.
   *
   * Called at the start of each {@link setBoardSlotHighlights} pass (so a
   * restyle never stacks a second chevron on the same slot) and from
   * {@link clearBoardSlotRects} (so a board rebuild can never leave a chevron
   * behind for a slot that no longer exists).
   */
  private clearBoardTargetChevrons(): void {
    for (const chevron of this.boardTargetChevrons) {
      chevron.destroy();
    }
    this.boardTargetChevrons = [];
  }

  /**
   * Paint one chevron over every legal slot that already holds a card — the
   * cell-level half of the legal-target guidance (RISE-0MVWNZ21U003TK8S).
   *
   * A legal **empty** slot gains no chevron: its full-cell highlight already
   * advertises it, so the two treatments complement rather than compete.
   */
  private paintBoardTargetChevrons(valid: ReadonlySet<number>): void {
    this.clearBoardTargetChevrons();
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (!valid.has(slot)) continue;
      const occupied =
        this.findBoardCard('player', slot) !== undefined ||
        this.findBoardCard('adversary', slot) !== undefined;
      if (!occupied) continue;
      this.paintSlotTargetChevron(slot);
    }
  }

  /**
   * The painted width of a legal-target chevron: the named width, clamped to
   * the slot cell's slack so the mark can never spill into a neighbouring
   * cell. Derived from the resolved board band (RISE-0MVWNZ21U003TK8S AC2).
   */
  private targetChevronWidth(): number {
    const cellWidth = boardSlotCellWidth(this.layout.board, BOARD_SLOT_COUNT);
    return Math.max(
      0,
      Math.min(
        RISING_SLOT_TARGET_CHEVRON_WIDTH,
        cellWidth - 2 * RISING_SLOT_TARGET_CHEVRON_MARGIN,
      ),
    );
  }

  /**
   * Paint the target chevron over one legal occupied slot.
   *
   * Centred on the slot's own {@link boardSlotPosition} `x` so it points at the
   * cell, and anchored vertically by {@link targetChevronY} so it marks the top
   * card's upper edge from above while staying inside the board band. The mark
   * is static (no tween, so reduced motion needs no separate state) and sits
   * above the cards but below the face-off panel
   * ({@link RISING_SLOT_TARGET_CHEVRON_DEPTH}); it is never made interactive.
   */
  private paintSlotTargetChevron(slot: number): void {
    const centre = this.boardSlotPosition(slot);
    const width = this.targetChevronWidth();
    const height = RISING_SLOT_TARGET_CHEVRON_HEIGHT;
    const chevron = this.scene.add.polygon(
      centre.x,
      targetChevronY(this.layout.board, RISING_CARD_H, height),
      targetChevronPoints(width, height),
      RISING_SLOT_TARGET_CHEVRON_FILL_COLOR,
      RISING_SLOT_TARGET_CHEVRON_FILL_ALPHA,
    );
    chevron.setStrokeStyle(
      RISING_SLOT_TARGET_CHEVRON_STROKE_WIDTH,
      RISING_SLOT_TARGET_CHEVRON_STROKE_COLOR,
      1,
    );
    chevron.setName(`board-slot-target-chevron-${slot}`);
    chevron.setData('legalTarget', true);
    chevron.setData('slotIndex', slot);
    chevron.setDepth(RISING_SLOT_TARGET_CHEVRON_DEPTH);
    this.boardTargetChevrons.push(chevron);
  }

  /**
   * Apply (or remove) the **empty-slot cell** treatment on one placeholder —
   * the full-cell stroke and tint an empty legal slot shows. An occupied legal
   * slot is instead marked above the cards by {@link paintBoardTargetGlows}
   * (an outline glow) and {@link paintSlotTargetChevron} (a cell chevron), so the
   * two treatments never fight for the same pixels.
   */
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
  private toCards(entries: readonly (Spirit | Adversary | MomentCard)[]): Card[] {
    return entries as unknown as Card[];
  }

  /** Destroy every display object owned by the renderer. */
  destroy(): void {
    this.unwireCardTooltipPointer();
    this.hideCardTooltip();
    this.cardTooltipCards = [];
    this.clearFaceOffIndications();
    this.clearHandSelection();
    this.clearTimelineSelectionPaint();
    this.arenaBackdrop.destroy();
    this.clearCompatibleHandHighlight();
    this.clearBoard();
    this.drawDeckPile.destroy();
    this.adversaryDeckPile.destroy();
    this.playerDiscardPile.destroy();
    this.adversaryDiscardPile.destroy();
    for (const face of this.discardMomentFaces.values()) {
      face.destroy();
    }
    this.discardMomentFaces.clear();
    this.discardPileHolds.clear();
    this.handView.destroy();
    this.adversaryHandView.destroy();
    this.playerVpText.destroy();
    this.adversaryVpText.destroy();
    this.endTurnButton?.destroy();
    this.endTurnButton = null;
    this.endTurnPressHandler = null;
  }
}

/**
 * The game-over dialog title for a settled match (RISE-0MW2AYWD3002KEV6).
 *
 * Reads the **composed match outcome** ({@link evaluateMatchOutcome}), the same
 * outcome the win/loss sting, the `game-end` event and the transcript read, so
 * the title can never disagree with them. A timeline-control win is a
 * `Victory` even when the VP totals are level (it is a decisive win, not a VP
 * tie), and a flag-off build keeps the unchanged victory-point grade —
 * `Victory` for a player win or a level VP standing, `Defeat` otherwise.
 *
 * Presentation only and pure: it recomputes no rule and reads no display
 * state, so the scene can mount it directly.
 *
 * @param state - the settled (game-over) state.
 */
export function risingEndStateTitle(state: RisingState): 'Victory' | 'Defeat' {
  return evaluateMatchOutcome(state).winner === 'player' ? 'Victory' : 'Defeat';
}

/**
 * The end-state detail copy for the game-over modal (RISE-0MVM8CS9S004ADDS AC1).
 *
 * `progressiveFaceOff` and the retained measurement-only `instantFaceOff` both
 * end the match the same way (RISE-0MW7V58ZP0058NMI): a side can make **no
 * legal action at all** (no card to place, draw or discard), i.e. an empty hand
 * and an empty deck, or a single side completes the **whole-timeline wall** (a
 * character in
 * every slot — Q2=A, the wall ends the match immediately). Last-slot occupancy
 * is no longer an end trigger, so the copy never words a last-slot race. The
 * retired death-date clock wording ("The Rising reaches <year>.") was deleted
 * with the clock (RISE-0MVRZKAKN002SFWM).
 *
 * When the composed match outcome ({@link evaluateMatchOutcome}) reports that
 * the **timeline-control** rule decided the match, the copy names the side
 * holding every slot (RISE-0MW2AYWD3002KEV6): a wall win is decisive even when
 * the VP totals are level. Otherwise the match ended on immobility and the
 * victory-point rule decided, so the copy names that end and the deciding rule
 * (decision Q1=B). The copy is a pure function of the settled state —
 * presentation only, it reads the pure outcome and end-condition evaluations
 * rather than recomputing any rule.
 *
 * @param state - the settled (game-over) state.
 */
export function risingEndStateCopy(state: RisingState): string {
  const outcome = evaluateMatchOutcome(state);
  if (outcome.decidedBy === 'timeline-control') {
    // A survived final chance (RISE-0MX1TBYQ4005NWI3) names the wall rule and
    // the answered last turn, so the player sees *why* the wall decided.
    if (state.finalChance !== null) {
      return outcome.winner === 'player'
        ? 'Your whole-timeline wall survived the adversary’s final chance — the match is yours.'
        : 'The adversary’s whole-timeline wall survived your final chance — the match is theirs.';
    }
    return outcome.winner === 'player'
      ? 'You hold every slot of the timeline — the match is yours.'
      : 'The adversary holds every slot of the timeline — the match is theirs.';
  }
  const evaluation = evaluateProgressiveEndCondition(state);
  if (evaluation.playerImmobile && evaluation.adversaryImmobile) {
    return 'Both sides have no cards left to draw, place or discard — victory points decide the match.';
  }
  if (evaluation.playerImmobile) {
    return 'You have no cards left to draw, place or discard — victory points decide the match.';
  }
  if (evaluation.adversaryImmobile) {
    return 'The adversary has no cards left to draw, place or discard — victory points decide the match.';
  }
  return 'The timeline reaches the present.';
}

/**
 * The **final-chance** notice copy (RISE-0MX1TBYQ4005NWI3 AC6).
 *
 * Names whose final turn it is and the consequence: the match ends at the end
 * of that turn unless the wall is broken by a face-off win or an exact tie
 * (Q2=B), while every normal action stays legal (Q3=B). Returns `null` when no
 * final chance is pending, so a caller can show/hide the notice directly off
 * the rules state. Pure and presentation-only.
 *
 * @param state - the live (not yet settled) state carrying the grant.
 */
export function risingFinalChanceCopy(state: RisingState): string | null {
  const grant = state.finalChance;
  if (grant === null) {
    return null;
  }
  return grant.side === 'player'
    ? 'Final chance: break the adversary’s wall with a face-off win or an exact tie, or the match ends at the end of this turn.'
    : 'The adversary has one final chance to break your wall with a face-off win or an exact tie.';
}
