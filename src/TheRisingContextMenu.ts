/**
 * 1916: The Rising — renderer-free context-menu model
 * (RISE-0MWO7Y5B5001LA98, parent RISE-0MWNEC7QC003KN5W).
 *
 * A right-click on a player card opens a menu that, in one place, **shows the
 * card's details** and **offers the actions** the rules allow for it. This
 * module produces that menu as data: the detail lines and an ordered list of
 * action descriptors. Painting it at the cursor, dismissing it and dispatching
 * a chosen action belong to the view and the turn controller; keeping the
 * model pure here means the menu can be unit-tested headlessly (the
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

import { ROSTER, type Spirit } from './TheRisingContent';
import { portraitAttribution } from './TheRisingAttribution';
import {
  DEFAULT_TOOLTIP_WIDTH_BUDGET,
  cardTooltipContent,
  cardTooltipLines,
  spiritTooltipSource,
  type TooltipWidthBudget,
} from './TheRisingCardTooltip';
import { canPlaceFromHand } from './TheRisingRules';
import { BOARD_SLOT_COUNT, transition, type RisingState } from './TheRisingState';

/** The stable kind of action a menu entry dispatches. */
export type ContextMenuActionKind = 'play-to-slot' | 'discard';

/**
 * One action entry in a context menu, in the order the player reads it.
 *
 * The descriptor is deliberately data-only: a view paints it and a dispatcher
 * routes it. `id` is the stable handle the view passes back (the sibling menu
 * view's action callback), and `slotIndex` carries the same timeline index in
 * typed form so no caller has to parse the id.
 */
export interface ContextMenuAction {
  /**
   * The stable dispatch id.
   *
   * `play-slot-<index>` for *Play to slot N* (the `<index>` is the **0-based**
   * timeline index) and `discard` for *Discard*.
   */
  readonly id: string;
  /** The player-facing label (`Play to Slot 3`, `Discard`). */
  readonly label: string;
  /**
   * Whether the action may be chosen.
   *
   * Legal actions are the only ones in the list, so an offered action is always
   * enabled; the flag exists so the view can render a disabled entry if a
   * future model ever needs one (the parent item records the omit-not-disable
   * decision).
   */
  readonly enabled: boolean;
  /** The action's typed kind, for dispatch without string parsing. */
  readonly kind: ContextMenuActionKind;
  /** The 0-based timeline slot the action targets (absent for *Discard*). */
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
  const card = handSpirit(cardId);
  if (!card || cardId === undefined) return null;

  const handIndexes = actionHandIndexes(handIndex, options.selectedHandIndexes ?? []);
  const playIds = handIndexes
    .map((index) => state.hand[index])
    .filter((id): id is string => handSpirit(id) !== null);
  // The discard batch mirrors `handleDiscardDrop`'s atomicity guard: a carried
  // index that no longer resolves refuses the **whole** batch rather than
  // silently discarding a smaller set.
  const discardIds = handIndexes.map((index) => state.hand[index]);

  const attribution = portraitAttribution(card.id, 'spirit')?.lines ?? [];
  const budget = options.budget ?? DEFAULT_TOOLTIP_WIDTH_BUDGET;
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
    detailContent: cardTooltipContent(source, attribution, [], budget),
    handIndexes,
    actions,
  };
}
