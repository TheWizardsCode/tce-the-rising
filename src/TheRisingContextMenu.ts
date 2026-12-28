/**
 * 1916: The Rising — renderer-free context-menu model
 * (RISE-0MWO7Y5B5001LA98, parent RISE-0MWNEC7QC003KN5W).
 *
 * A right-click on a player card opens a menu that, in one place, **shows the
 * card's details** and **offers the actions** the rules allow for it. This
 * module produces that menu as data: the detail lines and an ordered list of
 * action descriptors. Painting it at the cursor, dismissing it and dispatching
 * a chosen action belong to the engine's shared view and the turn controller;
 * keeping the model pure here means the menu can be unit-tested headlessly (the
 * {@link ./TheRisingCardTooltip} precedent) and — more importantly — that the
 * menu can never disagree with the gestures or the tooltip:
 *
 * - **One tooltip source.** Detail lines are composed by
 *   {@link cardTooltipLines} / {@link cardTooltipContent} from the same
 *   {@link spiritTooltipSource} facts the tooltip uses, at the same width
 *   budget and with the same portrait-attribution block, so the menu shows
 *   nothing the tooltip does not.
 * - **One legality seam.** *Play to slot N* entries are derived from
 *   {@link canPlaceFromHand} — the gate the play gesture itself runs — and
 *   *Discard* from the `discard-spirit` transition the discard gesture commits
 *   through. Nothing here re-implements a rule: an action the rules would
 *   reject is **omitted**, never offered disabled (the parent item's recorded
 *   decision).
 *
 * **The engine owns the overlay; this module owns the content.** Painting the
 * menu at the cursor, positioning it inside the viewport, focus, dismissal and
 * teardown belong to the engine's shared component (`@ui/ContextMenu`, adopted by
 * RISE-0MX231P5D002GSYL). This module produces exactly what the engine paints —
 * the detail lines and the ordered action descriptors (`ContextMenuViewContent`)
 * — and translates a chosen entry back into the game's own dispatch command
 * ({@link resolveContextMenuAction}). Nothing here touches the DOM, measures the
 * viewport or manages a listener.
 *
 * **Slot labels are 1-based, slot indexes are 0-based.** The timeline is
 * 0-based internally (slots 0–4 per side), so a *Play to slot N* action carries
 * the timeline index in its stable id (`play-slot-0`) and in `slotIndex`, while
 * the player-facing label names the slot the way a person counts
 * (`Play to Slot 1` for index 0) — the producer's answer recorded on the parent
 * item.
 *
 * **The pressed card vs the pending play.** The gesture rule is the shipped one
 * ({@link ./scenes/TheRisingTurnController.playHandIndexes}): when the
 * right-clicked card is part of a pending multi-card selection the whole
 * selection is the unit of the action, otherwise just the pressed card. The
 * selection is supplied by the caller, never read from scene state, so the
 * model stays renderer-free.
 *
 * @module TheRisingContextMenu
 */

import { ROSTER, type Spirit, figureNameById, findMomentById } from './TheRisingContent';
import { portraitAttribution } from './TheRisingAttribution';
import {
  DEFAULT_TOOLTIP_WIDTH_BUDGET,
  attachedMomentLines,
  cardTooltipContent,
  cardTooltipLines,
  momentTooltipContent,
  momentTooltipLines,
  momentTooltipSource,
  spiritTooltipSource,
  stackSummaryLines,
  type CardStackSummary,
  type CardStackSummaryMember,
  type TooltipWidthBudget,
} from './TheRisingCardTooltip';
import type { BoardSide } from './TheRisingOrdering';
import { canPlaceFromHand } from './TheRisingRules';
import {
  BOARD_SLOT_COUNT,
  effectiveStrength,
  stackMembers,
  stackRepresentativeDeathYear,
  stackStrength,
  transition,
  type RisingState,
  type SpiritPlacement,
} from './TheRisingState';
import { canMoveStackOnTimeline } from './TheRisingTimelineMove';
// The engine's context-menu contract is imported from its precise module path
// (`@ui/ContextMenu`), not the `@ui` barrel: the barrel re-exports
// Phaser-coupled modules that cannot be evaluated in a Node unit environment,
// while this module loads cleanly (the `@ui/Tooltip` precedent in the engine's
// own node-safety note). The imports are type-only, so they erase at build time
// and the headless specs never load the module at all.
import type {
  ContextMenuAction as EngineContextMenuAction,
  ContextMenuRequest as EngineContextMenuRequest,
} from '@ui/ContextMenu';

/**
 * The stable kind of action a menu entry dispatches.
 *
 * Game vocabulary, so it stays here: the engine's descriptor carries only a
 * stable id, the player-facing label and an optional enabled/reason pair.
 */
export type ContextMenuActionKind =
  | 'play-to-slot'
  | 'discard'
  | 'move-stack-up'
  | 'move-stack-down'
  | 'retire';

/**
 * One action entry in a context menu, in the order the player reads it.
 *
 * This is the game's **subtype** of the engine descriptor: `id`, `label` and the
 * optional enabled/reason pair are the engine contract (what it paints and hands
 * back), while `kind` and `slotIndex` are the game's own dispatch data. The
 * engine recovers nothing from them — it returns the descriptor it was handed,
 * and {@link resolveContextMenuAction} maps its `id` back into a
 * {@link ContextMenuDispatchCommand}.
 *
 * The stable `id` is the handle the engine passes back, and `slotIndex` carries
 * the same timeline index in typed form so no caller has to parse the id.
 */
export interface ContextMenuAction extends EngineContextMenuAction {
  /**
   * The stable dispatch id.
   *
   * `play-slot-<index>` for *Play to slot N* (the `<index>` is the **0-based**
   * timeline index), `discard` for a hand card's *Discard*, `move-up` /
   * `move-down` for a stack's adjacent reposition (the later / earlier slot)
   * and `retire` for a stack's *Discard* (retire).
   */
  readonly id: string;
  /** The player-facing label (`Play to Slot 3`, `Discard`, `Move up`). */
  readonly label: string;
  /**
   * Whether the action may be chosen.
   *
   * Legal actions are the only ones in the list, so an offered action is always
   * enabled; the flag exists so the engine can render a disabled entry if a
   * future model ever needs one (the parent item records the omit-not-disable
   * decision).
   */
  readonly enabled: boolean;
  /** The action's typed kind, for dispatch without string parsing. */
  readonly kind: ContextMenuActionKind;
  /**
   * The 0-based timeline slot this action treats as its destination: the slot a
   * *Play to slot N* entry occupies, or the adjacent slot a stack move would
   * enter. Absent for *Discard* / *Retire*, which act on the whole hand batch
   * or the menu's own stack.
   */
  readonly slotIndex?: number;
}

/**
 * The renderer-supplied facts the model needs — the one seam back to the scene.
 *
 * The renderer owns the shared era-title lookup (the same map its tooltip
 * composition reads), so the menu and the tooltip always resolve an era to the
 * same chapter title. Everything else the model needs is renderer-free data.
 */
export interface ContextMenuRendererFacts {
  /** The resolved era chapter title for an era id. */
  eraTitleFor(eraId: string): string;
}

/** The hand card a hand-card menu was built for, resolved at event time. */
export interface HandCardMenuTarget {
  /** The target kind — a card in the player's hand. */
  readonly kind: 'hand-card';
  /** The card's position in the live hand. */
  readonly handIndex: number;
  /** The card's id, so a viewer can re-check the target is still live. */
  readonly cardId: string;
}

/** The renderer-free model of a hand-card context menu. */
export interface HandCardMenuModel {
  /** The hand card the menu describes and acts on. */
  readonly target: HandCardMenuTarget;
  /** The logical detail lines — exactly {@link cardTooltipLines}' composition. */
  readonly detailLines: readonly string[];
  /**
   * The width-wrapped detail text — exactly {@link cardTooltipContent}'s
   * composition, ready for an overlay that paints the tooltip's visual
   * language.
   */
  readonly detailContent: string;
  /** The hand positions the actions act on (the pressed card, or its selection). */
  readonly handIndexes: readonly number[];
  /** The legal actions, in reading order: play entries ascending, then discard. */
  readonly actions: readonly ContextMenuAction[];
}

/** Options a caller may pass to {@link buildHandCardMenu}. */
export interface HandCardMenuOptions {
  /**
   * The live hand selection.
   *
   * When it contains the pressed `handIndex`, the menu's play and discard act
   * on the **whole** selection — the shipped gesture rule — otherwise on the
   * pressed card alone. Ignored when empty.
   */
  readonly selectedHandIndexes?: readonly number[];
  /** The width budget the detail lines wrap to (defaults to the tooltip's). */
  readonly budget?: TooltipWidthBudget;
}

/** The board stack a board-stack menu describes and acts on. */
export interface BoardStackMenuTarget {
  /** The target kind — a player stack on the shared timeline board. */
  readonly kind: 'board-stack';
  /** The side owning the stack (always `'player'` for an offered menu). */
  readonly side: BoardSide;
  /** The 0-based timeline slot holding the stack. */
  readonly slotIndex: number;
  /** Every member's id, bottom → top — the whole stack, never one member. */
  readonly cardIds: readonly string[];
}

/**
 * The slot a caller right-clicked.
 *
 * Only the slot and side are read: the stack's membership, details and legal
 * actions are all resolved from the live state, so a right-click on **any**
 * member of a stack yields the same whole-stack menu (AC4).
 */
export interface BoardStackMenuSubject {
  /** The side the clicked card belongs to. */
  readonly side: BoardSide;
  /** The 0-based timeline slot the clicked card occupies. */
  readonly slotIndex: number;
}

/** The renderer-free model of a player timeline-stack context menu. */
export interface BoardStackMenuModel {
  /** The whole stack the menu describes and acts on. */
  readonly target: BoardStackMenuTarget;
  /** The logical detail lines — {@link cardTooltipLines}' composition. */
  readonly detailLines: readonly string[];
  /** The width-wrapped detail text, ready for the tooltip's visual language. */
  readonly detailContent: string;
  /** The legal stack actions, in reading order: move up, move down, discard. */
  readonly actions: readonly ContextMenuAction[];
}

/** Options a caller may pass to {@link buildBoardStackMenu}. */
export interface BoardStackMenuOptions {
  /** The width budget the detail lines wrap to (defaults to the tooltip's). */
  readonly budget?: TooltipWidthBudget;
}

/**
 * Where the player pressed: viewport (client / screen) coordinates.
 *
 * The DOM menu paints at the pointer, so the event-time pointer position is
 * carried through unchanged from the input layer — never a paint-time one.
 */
export interface ContextMenuPointerPosition {
  /** Pointer X in viewport (client) coordinates. */
  readonly screenX: number;
  /** Pointer Y in viewport (client) coordinates. */
  readonly screenY: number;
}

/**
 * One context-menu request: the model to paint and where to paint it.
 *
 * This is the seam between the pointer wiring (which resolves the pressed face
 * to a live target and builds the model) and the menu view (which paints it).
 * A request is built afresh on **every** secondary-button press, so a repaint
 * or a shifted card can never make the menu act on the wrong card.
 */
export interface ContextMenuRequest extends ContextMenuPointerPosition {
  /** The renderer-free model of the pressed card's menu. */
  readonly model: HandCardMenuModel | BoardStackMenuModel;
}

/**
 * Translate a game request into the engine's content request.
 *
 * The engine paints a {@link ContextMenuViewContent} (detail lines plus ordered
 * actions) and forwards the event-time target back with the chosen entry; this
 * is the one adapter between the game's model-shaped request and that contract.
 * Every field is carried through unchanged — the engine neither filters the
 * actions nor derives either half from game state.
 *
 * @param request The event-time menu request the renderer built.
 * @returns The request the engine's controller `show` takes.
 */
export function toContextMenuViewRequest(
  request: ContextMenuRequest,
): EngineContextMenuRequest<HandCardMenuTarget | BoardStackMenuTarget> {
  return {
    content: request.model,
    screenX: request.screenX,
    screenY: request.screenY,
    target: request.model.target,
  };
}

/**
 * The turn-controller call a chosen menu action resolves to.
 *
 * The view hands back the action's descriptor; this is the renderer-free
 * translation of that descriptor (plus the event-time menu target) into the
 * controller's dispatch seam. Keeping the translation here — rather than in the
 * scene — means the button/slot mapping is unit-testable without a DOM, a
 * Phaser scene or a live renderer, and the scene's only job is to forward the
 * command to the matching controller method.
 */
export type ContextMenuDispatchCommand =
  | {
      /** Play the pressed hand card (or its selection) to a timeline slot. */
      readonly kind: 'hand-play';
      /** The pressed card's live hand position. */
      readonly handIndex: number;
      /** The 0-based timeline slot the action names. */
      readonly slotIndex: number;
    }
  | {
      /** Discard the pressed hand card (or its selection). */
      readonly kind: 'hand-discard';
      /** The pressed card's live hand position. */
      readonly handIndex: number;
    }
  | {
      /** Move the whole player stack to an adjacent slot. */
      readonly kind: 'stack-move';
      /** The stack's side (the menu only ever offers the player's own). */
      readonly side: BoardSide;
      /** The 0-based slot currently holding the stack. */
      readonly slotIndex: number;
      /** The adjacent direction the stack moves in. */
      readonly direction: 'up' | 'down';
    }
  | {
      /** Retire the whole player stack to the discard pile. */
      readonly kind: 'stack-retire';
      /** The stack's side (the menu only ever offers the player's own). */
      readonly side: BoardSide;
      /** The 0-based slot holding the stack. */
      readonly slotIndex: number;
    };

/**
 * Translate a chosen menu action into the controller dispatch it must perform.
 *
 * The chosen entry arrives from the engine as *its* descriptor — a stable `id`
 * plus copy, with no game vocabulary — so the game's own descriptor is looked up
 * in the **request built at event time** (never a paint-time capture). That is
 * what keeps a repaint that shifted the hand or the board from making the action
 * act on the card the player used to see: the id is only a handle, the model of
 * the request the menu was opened for is the authority.
 *
 * A descriptor whose id the open request does not offer, or whose kind does not
 * belong to the target's menu kind, resolves to `null` — a mismatched or stale
 * action is a no-op, not a wrong-card action.
 *
 * @param request The menu request the action was chosen from.
 * @param action  The chosen descriptor (`id` is all that is read).
 * @returns The controller dispatch, or `null` when the descriptor is not a
 *   legal action for this menu target.
 */
export function resolveContextMenuAction(
  request: ContextMenuRequest,
  action: Pick<EngineContextMenuAction, 'id'>,
): ContextMenuDispatchCommand | null {
  const { target } = request.model;
  const chosen = request.model.actions.find((candidate) => candidate.id === action.id);
  if (!chosen) return null;

  if (target.kind === 'hand-card') {
    if (chosen.kind === 'play-to-slot' && chosen.slotIndex !== undefined) {
      return {
        kind: 'hand-play',
        handIndex: target.handIndex,
        slotIndex: chosen.slotIndex,
      };
    }
    if (chosen.kind === 'discard') {
      return { kind: 'hand-discard', handIndex: target.handIndex };
    }
    return null;
  }

  if (chosen.kind === 'move-stack-up') {
    return {
      kind: 'stack-move',
      side: target.side,
      slotIndex: target.slotIndex,
      direction: 'up',
    };
  }
  if (chosen.kind === 'move-stack-down') {
    return {
      kind: 'stack-move',
      side: target.side,
      slotIndex: target.slotIndex,
      direction: 'down',
    };
  }
  if (chosen.kind === 'retire') {
    return { kind: 'stack-retire', side: target.side, slotIndex: target.slotIndex };
  }
  return null;
}

/** The stable id of the *Play to slot N* action for a 0-based timeline index. */
function playToSlotActionId(slotIndex: number): string {
  return `play-slot-${slotIndex}`;
}

/** The stable id of the *Discard* action. */
const DISCARD_ACTION_ID = 'discard';

/** The player-facing label of the *Play to slot N* action for a 0-based index. */
function playToSlotActionLabel(slotIndex: number): string {
  return `Play to Slot ${slotIndex + 1}`;
}

/**
 * The hand positions a gesture that pressed `handIndex` acts on.
 *
 * The shipped rule ({@link ./scenes/TheRisingTurnController}'s
 * `playHandIndexes`): the whole pending selection when the pressed card belongs
 * to it, otherwise just the pressed card. Pure, so the model can apply it
 * without the controller's private selection state.
 *
 * @param handIndex           The pressed hand position.
 * @param selectedHandIndexes The live pending selection, if any.
 */
function actionHandIndexes(
  handIndex: number,
  selectedHandIndexes: readonly number[] = [],
): number[] {
  return selectedHandIndexes.includes(handIndex) ? [...selectedHandIndexes] : [handIndex];
}

/** The spirit a hand id resolves to, or `null` for a moment / unknown id. */
function handSpirit(cardId: string | undefined): Spirit | null {
  if (cardId === undefined) return null;
  return ROSTER.spirits.find((candidate) => candidate.id === cardId) ?? null;
}

/**
 * Build the renderer-free model of the context menu for one hand card.
 *
 * Produces the card's detail lines (the tooltip's composition, unchanged) and
 * the ordered list of actions the rules allow:
 *
 * - *Play to slot N* for every timeline slot {@link canPlaceFromHand} accepts
 *   for the pending play, ascending by index, labelled 1-based;
 * - *Discard* when the `discard-spirit` transition accepts the pending batch.
 *
 * Actions the rules reject are omitted. The model does not touch game state, so
 * it can be rebuilt from the live state on every event — a hand index that has
 * shifted since paint time resolves to the card that is there now.
 *
 * @param handIndex The pressed hand position.
 * @param state     The live game state.
 * @param renderer  The renderer facts (era-title resolution).
 * @param options   The pending selection and the tooltip width budget.
 * @returns The menu model, or `null` when there is no figure at that position
 *   (an empty slot, or a moment card — whose facts and actions are not a figure
 *   menu and are out of scope for this item).
 */
export function buildHandCardMenu(
  handIndex: number,
  state: RisingState,
  renderer: ContextMenuRendererFacts,
  options: HandCardMenuOptions = {},
): HandCardMenuModel | null {
  const cardId = state.hand[handIndex];
  if (cardId === undefined) return null;
  const handIndexes = actionHandIndexes(handIndex, options.selectedHandIndexes ?? []);
  const budget = options.budget ?? DEFAULT_TOOLTIP_WIDTH_BUDGET;

  // A moment hand card offers the same slot-target actions derived from the
  // single placement gate: Play to Slot N for every gate-legal slot, and
  // Discard when the discard transition accepts it.
  const moment = findMomentById(cardId);
  if (moment) {
    const discardIds = handIndexes.map((index) => state.hand[index]);
    const names = moment.figures.map((figureId) => figureNameById(figureId));
    const source = momentTooltipSource(moment, names);
    const actions: ContextMenuAction[] = [];
    for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
      if (!canPlaceFromHand(state, cardId, slotIndex).legal) continue;
      actions.push({
        id: playToSlotActionId(slotIndex),
        label: playToSlotActionLabel(slotIndex),
        enabled: true,
        kind: 'play-to-slot',
        slotIndex,
      });
    }
    if (
      discardIds.length > 0 &&
      discardIds.every((id): id is string => id !== undefined) &&
      transition(state, { type: 'discard-spirit', spiritIds: discardIds }).result.legal
    ) {
      actions.push({
        id: DISCARD_ACTION_ID,
        label: 'Discard',
        enabled: true,
        kind: 'discard',
      });
    }
    return {
      target: { kind: 'hand-card', handIndex, cardId },
      detailLines: momentTooltipLines(source),
      detailContent: momentTooltipContent(source, budget),
      handIndexes,
      actions,
    };
  }

  const card = handSpirit(cardId);
  if (!card) return null;

  const playIds = handIndexes
    .map((index) => state.hand[index])
    .filter((id): id is string => handSpirit(id) !== null);
  // The discard batch mirrors `handleDiscardDrop`'s atomicity guard: a carried
  // index that no longer resolves refuses the **whole** batch rather than
  // silently discarding a smaller set.
  const discardIds = handIndexes.map((index) => state.hand[index]);

  const attribution = portraitAttribution(card.id, 'spirit')?.lines ?? [];
  const source = spiritTooltipSource(card, renderer.eraTitleFor(card.eraId));

  const actions: ContextMenuAction[] = [];
  for (let slotIndex = 0; slotIndex < BOARD_SLOT_COUNT; slotIndex += 1) {
    if (!canPlaceFromHand(state, playIds, slotIndex).legal) continue;
    actions.push({
      id: playToSlotActionId(slotIndex),
      label: playToSlotActionLabel(slotIndex),
      enabled: true,
      kind: 'play-to-slot',
      slotIndex,
    });
  }
  if (
    discardIds.length > 0 &&
    discardIds.every((id): id is string => id !== undefined) &&
    transition(state, { type: 'discard-spirit', spiritIds: discardIds }).result.legal
  ) {
    actions.push({
      id: DISCARD_ACTION_ID,
      label: 'Discard',
      enabled: true,
      kind: 'discard',
    });
  }

  return {
    target: { kind: 'hand-card', handIndex, cardId },
    detailLines: cardTooltipLines(source, attribution),
    detailContent: cardTooltipContent(source, attribution, [], [], budget),
    handIndexes,
    actions,
  };
}

/** The stable id of the *Move up* action (the **later**, higher-numbered slot — to the **right** on the drawn timeline). */
const MOVE_UP_ACTION_ID = 'move-up';

/** The stable id of the *Move down* action (the **earlier**, lower-numbered slot — to the **left** on the drawn timeline). */
const MOVE_DOWN_ACTION_ID = 'move-down';

/** The stable id of a stack's *Discard* (retire) action. */
const RETIRE_ACTION_ID = 'retire';

/** The stack summary the tooltip composition expects, built from state accessors. */
function boardStackSummary(
  state: RisingState,
  slotIndex: number,
  members: readonly SpiritPlacement[],
): CardStackSummary {
  return {
    members: members.map((member): CardStackSummaryMember => {
      const figure = ROSTER.spirits.find((candidate) => candidate.id === member.spiritId);
      const reduction = member.strengthReduction;
      return {
        name: figure?.name ?? member.spiritId,
        strength: effectiveStrength(figure?.strength, reduction),
        ...(reduction === undefined || reduction <= 0 ? {} : { strengthReduction: reduction }),
      };
    }),
    totalStrength: stackStrength(state.board, slotIndex, 'player'),
    representativeDeathYear: stackRepresentativeDeathYear(state.board, slotIndex, 'player'),
  };
}

/**
 * Resolve the logical tooltip lines for a moment attached to a stack's top
 * member, or `[]` when there is none (RISE-0MWTXTO86004BKXJ).
 *
 * The renderer-free {@link attachedMomentLines} composes the block; this helper
 * only resolves the moment from its id and its participants' display names, so
 * the menu and the hover tooltip show the same attached-card facts.
 *
 * @param momentId The top member's attached moment id, if any.
 */
function attachedMomentDetailLines(momentId: string | undefined): readonly string[] {
  if (!momentId) return [];
  const moment = findMomentById(momentId);
  if (!moment) return [];
  const names = moment.figures.map((figureId) => figureNameById(figureId));
  return attachedMomentLines(momentTooltipSource(moment, names));
}

/**
 * Build the renderer-free model of the context menu for a player timeline
 * stack (RISE-0MWO84D9L004QHBH).
 *
 * The **whole stack** is the unit of every action, whichever member was
 * right-clicked: the model names the stack's slot and every member (bottom →
 * top) and offers
 *
 * - *Move up* when the **later** adjacent slot is a legal destination for the
 *   stack ({@link canMoveStackOnTimeline}, the same board-target predicate the
 *   move highlights and drag path use) and *Move down* when the **earlier**
 *   one is — *up* is the next higher-numbered timeline slot, which is drawn to
 *   the **right** (a later time period; a stack in slot 3 moves up into slot
 *   4), *down* the next lower one, drawn to the **left** (an earlier time
 *   period), per the producer's correction on RISE-0MWJNMYZ4002CK5V;
 * - *Discard* (retire) when the `retire-spirit` transition — the seam behind the
 *   view's `commitRetire` — accepts the slot (uncontested and in an action
 *   phase).
 *
 * Illegal actions are omitted, never offered disabled (the parent item's
 * decision): each action is listed only when its own legality seam accepts it.
 * The move entries describe *board* destinations, so the turn-controller
 * dispatch still owns the phase gate the `move-timeline-card` transition
 * applies (exactly as the click/drag path does). The detail lines reuse the
 * tooltip composition — the top member's facts, the stack summary block and any
 * moment played onto that member — so the menu can never disagree with the
 * tooltip.
 * Renderer-free: no Phaser or scene import is involved.
 *
 * @param subject  The clicked slot and its side.
 * @param state    The live game state.
 * @param renderer The renderer facts (era-title resolution).
 * @param options  The tooltip width budget.
 * @returns The menu model, or `null` when the slot holds no player stack or
 *   the clicked side is the adversary's (not player-controllable).
 */
export function buildBoardStackMenu(
  subject: BoardStackMenuSubject,
  state: RisingState,
  renderer: ContextMenuRendererFacts,
  options: BoardStackMenuOptions = {},
): BoardStackMenuModel | null {
  if (subject.side !== 'player') return null;
  const slotIndex = subject.slotIndex;
  const members = stackMembers(state.board, slotIndex, 'player');
  if (members.length === 0) return null;

  const top = members[members.length - 1]!;
  const topCard = ROSTER.spirits.find((candidate) => candidate.id === top.spiritId);
  if (!topCard) return null;

  const summary = boardStackSummary(state, slotIndex, members);
  const summaryLines = stackSummaryLines(summary);
  const attribution = portraitAttribution(topCard.id, 'spirit')?.lines ?? [];
  const source = spiritTooltipSource(
    topCard,
    renderer.eraTitleFor(topCard.eraId),
    top.strengthReduction,
  );
  // A moment bound to this slot is part of what the hover tooltip shows, so
  // the menu repeats it to keep the two surfaces in agreement.
  const attachedLines = attachedMomentDetailLines(state.board[slotIndex]?.playerMomentId);
  const budget = options.budget ?? DEFAULT_TOOLTIP_WIDTH_BUDGET;

  const actions: ContextMenuAction[] = [];
  // *Move up* is the next higher-numbered slot (drawn to the right, a later
  // time period) and *Move down* the next lower one (to the left, an earlier
  // time period), per the producer's correction on RISE-0MWJNMYZ4002CK5V; the
  // listing order stays up-above-down because that is the order the player
  // reads.
  const laterSlot = slotIndex + 1;
  if (laterSlot < BOARD_SLOT_COUNT && canMoveStackOnTimeline(state, slotIndex, laterSlot)) {
    actions.push({
      id: MOVE_UP_ACTION_ID,
      label: 'Move up',
      enabled: true,
      kind: 'move-stack-up',
      slotIndex: laterSlot,
    });
  }
  const earlierSlot = slotIndex - 1;
  if (earlierSlot >= 0 && canMoveStackOnTimeline(state, slotIndex, earlierSlot)) {
    actions.push({
      id: MOVE_DOWN_ACTION_ID,
      label: 'Move down',
      enabled: true,
      kind: 'move-stack-down',
      slotIndex: earlierSlot,
    });
  }
  if (transition(state, { type: 'retire-spirit', slotIndex }).result.legal) {
    actions.push({
      id: RETIRE_ACTION_ID,
      label: 'Discard',
      enabled: true,
      kind: 'retire',
    });
  }

  return {
    target: {
      kind: 'board-stack',
      side: 'player',
      slotIndex,
      cardIds: members.map((member) => member.spiritId),
    },
    detailLines: cardTooltipLines(source, attribution, summaryLines, attachedLines),
    detailContent: cardTooltipContent(source, attribution, summaryLines, attachedLines, budget),
    actions,
  };
}
