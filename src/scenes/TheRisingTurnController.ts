/**
 * TheRisingTurnController -- the interactive layer for 1916: The Rising.
 *
 * This module wires the player's pointer interactions to the pure game logic
 * from the draw-or-play redesign (RISE-0MV75X0CS0059QL1) and paints the result
 * through the renderer/animator:
 *
 *   - **Draw** — free draw: clicking the draw deck moves the front card into
 *     the hand (no Memory, no conversation, no Insight — AC2).
 *   - **Hand → play** — clicking a hand card selects it, and clicking (or
 *     dragging onto) a **highlighted** slot of the player's side of the
 *     **shared 5-slot board** plays it there. Highlights derive from the
 *     ordered-placement legality, so a slot that would place the card out of
 *     timeline order is never offered and a click or drop there is rejected
 *     with the ordering reason.
 *   - **Discard** — clicking the discard zone with a selection, or dragging any
 *     selected hand card onto it, moves the **whole selection** to the face-up
 *     discard pile as the turn's single action (RISE-0MVLJDY46000S9I7 AC3,
 *     RISE-0MW3UHO4M004BMET, RISE-0MW3UHNTF00958JQ): the escape hatch when
 *     ordered placement leaves no legal slot, and the drag carries the
 *     selection exactly as it does for a play. The batch discard is one
 *     reversible undo step and is recorded in the transcript; an illegal
 *     discard (wrong phase) is rejected with the rules reason and no state
 *     change. Every card is **presented**: each hand position is captured
 *     before the repaint, the batch is applied, and the cards then fly to the
 *     pile centre (the pile's new top only appears when the last lands) while
 *     the round's settle and the adversary round wait for the final landing —
 *     the {@link discardPresentationActive} guard refuses a second discard
 *     mid-flight (RISE-0MW18M9NJ0094BUY AC1/AC4).
 *   - **Immediate face-off** — a placement that contests a slot resolves it
 *     at once (strength + support; an exact tie is a mutual
 *     destruction — both cards leave and nobody scores), the losing card
 *     leaves and the winner's side scores the loser's strength in
 *     VP. A slot-0 resolution scores the winner its own card too, clears both
 *     cards and compacts the timeline to the front (the surviving row re-opens
 *     at slot 0), cascading
 *     while slot 0 is re-contested. The cascade is exposed on
 *     {@link lastImmediateResolution}. Under `instantFaceOff` each resolved
 *     step's `discard`-destination losers are captured **before** the settled
 *     repaint and flown to their owner's discard pile centre on that step's
 *     beat (the disposal flight, RISE-0MW3MIV5U0031FK9) — one flight per
 *     disposal, and none for `deck`-destination disposals or a tied step.
 *   - **Adversary round** — once the player's action settles, the adversary
 *     draws or places under the same cap (deterministic policy). A contesting
 *     placement runs the same immediate cascade. A draw flies into its hand
 *     and a placement flies from the adversary hand onto its slot (revealing
 *     its face on landing when the hand is face-down) — both *after* the new
 *     state is applied, so the flight always targets the freshly painted
 *     sprite and never gates the rules (RISE-0MVN2IDVL002NA9C). A contested
 *     placement is then **held** for the face-off — fly → hold → duel: the
 *     attacker stays beside its defender on the slot through the face-off
 *     hold ({@link RISING_CASCADE_HOLD}), and the settled outcome repaints
 *     only after that beat, when the face-off beats play
 *     (RISE-0MVXBSR4I008N0PF, RISE-0MVXBSRH4005HTCD). Both initiators'
 *     contested placements are sequenced by the **one** shared routine
 *     ({@link presentContestedPlacement}), so their beats cannot drift
 *     (RISE-0MWMRBSHP003UMNO). An adversary hand
 *     discard flies from the hand to its pile; an adversary **retire** flies
 *     the whole retired stack from its timeline slot to the pile, and both
 *     defer the round hand-off to the last landing so the retire reads exactly
 *     as one discard turn (RISE-0MWKLL48T000UUOO AC4).
 *
 * The controller is deliberately decoupled from the concrete scene: it takes a
 * `Phaser.Scene`, the renderer, the animator, and state accessors, so a browser
 * test can drive it against the real scene while the pure rules stay testable.
 *
 * The conversation overlay, the Memory/Insight HUD and the old timeline/market
 * renderers are retired (AC4): `conversation` is kept as a `null` sentinel so
 * callers that probe for a retired overlay fail closed.
 *
 * @module src/scenes/TheRisingTurnController
 */

import Phaser from 'phaser';
import { UndoRedoManager } from '@core-engine/UndoRedoManager';
import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import { createDragDropManager, type DragDropManager } from '@ui';
import {
  applyPlay,
  canMoveStackOnTimeline,
  canPlaceFromHand,
  describeVoidedContestReason,
  evaluateMatchOutcome,
  evaluateSupportBonus,
  evaluateFinalChanceSettlement,
  evaluateMoveStackOnTimeline,
  evaluateProgressiveEndCondition,
  orderSpiritPlay,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardSide,
  type CardDisposal,
  type PlayResult,
  type SupportBonus,
  type ImmediateFaceOffResolution,
  type ImmediateFaceOffStep,
  type ImmediatePlacement,
  type ProgressiveEndConditionEvaluation,
  type SlotFaceOff,
} from '../TheRisingRules';
import {
  ROSTER,
  ADVERSARIES,
  adultWindow,
  adultWindowsOverlap,
  findMomentById,
  momentSignedValueForCard,
  isMomentId,
  type AdultWindow,
  type Spirit,
  type Adversary,
  type MomentCard,
} from '../TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  canDraw,
  reorderHand,
  momentSweptByPlacement,
  stackDepth,
  stackMembers,
  stackStrength,
  topOfStack,
  transition,
  type MomentSweepInfo,
  type RisingState,
} from '../TheRisingState';
import type { ContextMenuRequest } from '../TheRisingContextMenu';
import { drawCard } from '../TheRisingEconomy';
import { getDrawAndPlay } from '../TheRisingDrawAndPlay';
import { getTurnDraw } from '../TheRisingTurnDraw';
import { playAdversaryRound, type AdversaryRoundResult, type MomentPlayScore } from '../TheRisingAdversary';
import {
  RISING_BOARD_CARD_OFFSET, RISING_CARD_H, RISING_CARD_W,
  TheRisingRenderer, risingFinalChanceCopy
} from './TheRisingRenderer';
import {
  RISING_DISCARD_FLIGHT_DEPTH,
  RISING_SLOT_DROP_PADDING,
  RISING_SUPPORT_PREVIEW_DEPTH,
  RISING_SUPPORT_PREVIEW_DEPTH_STEP,
} from './TheRisingConstants';
import {
  stackFanSpreads,
  supportPreviewFanBudget,
} from './TheRisingLayoutAdapter';
import {
  RISING_CASCADE_HOLD,
  RISING_DISCARD_FLIGHT_DURATION,
  RISING_DISCARD_REVEAL_MS,
  arenaDuelSequence,
  cascadeReleaseOffset,
  cascadeStepOffset,
  composeArenaRows,
  dragFanOffsets,
  type ArenaRowCard,
  type ArenaRows,
  type CardExitTarget,
  type DragFanMember,
  type RisingCardTarget,
  type TimelineShiftCardMove,
  type TheRisingAnimator,
} from './TheRisingAnimator';
import type { TheRisingTranscriptRecorder } from '../TheRisingTranscript';
import { TheRisingEventLog } from '../TheRisingEvents';
import type { GameEventEmitter } from '@core-engine/GameEventEmitter';
import { DiscardSpiritCommand, EndTurnCommand, MoveTimelineStackCommand, PlaceSpiritCommand, PlayMomentCommand, ReorderHandCommand, RetireSpiritCommand } from './TheRisingCommands';

// The turn's undo/redo commands live in a Phaser-free module
// (`TheRisingCommands.ts`) so they can be unit-tested in Node; they are
// re-exported here for callers that referenced them on the controller.
export { DiscardSpiritCommand, EndTurnCommand, MoveTimelineStackCommand, PlaceSpiritCommand, PlayMomentCommand, ReorderHandCommand, RetireSpiritCommand } from './TheRisingCommands';

/** The UI interaction mode (separate from the pure state-machine phase). */
export type RisingUiPhase = 'idle' | 'placing';

/**
 * The inputs to the HUD End turn button's enable gate
 * (RISE-0MXN5P81T0097O33 AC3).
 */
export interface EndTurnGateInput {
  readonly phase: RisingState['phase'];
  readonly gameOver: boolean;
  readonly uiPhase: RisingUiPhase;
  readonly resolutionSequenceActive: boolean;
  readonly drawPresentationActive: boolean;
  readonly discardPresentationActive: boolean;
  readonly retirePresentationActive: boolean;
}

/**
 * Whether the End turn button is enabled: the player's turn (phase `idle` or
 * `draw`, not game over), no non-idle UI phase, and no draw/discard/retire
 * presentation or end-of-round resolution sequence in flight.
 */
export function isEndTurnGateOpen(input: EndTurnGateInput): boolean {
  if (input.gameOver) return false;
  if (input.phase !== 'idle' && input.phase !== 'draw') return false;
  if (input.uiPhase !== 'idle') return false;
  if (input.resolutionSequenceActive) return false;
  if (input.drawPresentationActive) return false;
  if (input.discardPresentationActive) return false;
  if (input.retirePresentationActive) return false;
  return true;
}

/**
 * Build the End turn button's press handler: dispatch the controller's
 * `handleEndTurn()` exactly once, then refresh the button's gated state
 * (RISE-0MXN5P81T0097O33 AC5).
 */
export function createEndTurnPressHandler(
  controller: { handleEndTurn: () => unknown } | null | undefined,
  refresh: () => void,
): () => void {
  return () => {
    controller?.handleEndTurn();
    refresh();
  };
}

/** Distance (px) a selected hand card is raised out of the hand row. */
export const HAND_SELECTION_LIFT = 20;

/**
 * Vertical tolerance (px) around the hand card centres for the reorder zone.
 *
 * Mirrors the core `HandView` hand-row band (`REORDER_ROW_BAND_PADDING`), so a
 * release the engine's `isPointerInHandRowBand` accepts is always inside the
 * zone that offers it — a narrower zone would silently refuse edge releases
 * (RISE-0MWCQA5VB003H029 AC1).
 */
const HAND_REORDER_BAND_PADDING = 24;

/**
 * The name a discard records for a card.
 *
 * A figure carries `name`; a moment carries `title` (a moment has no figure
 * name). The transcript and the live feed read this, so a discarded moment
 * reads as a moment rather than as a blank or an id
 * (RISE-0MWSJOXOJ004S00L AC1).
 */
function discardableCardName(card: Spirit | MomentCard): string {
  return 'title' in card ? card.title : card.name;
}

/**
 * The toast shown when a multi-card drag's fan straddles two timeline slots.
 *
 * One action lands in **one** slot (RISE-0MVOHRK1Z008MEN2): a play that would
 * spread across slots is refused as a whole, so the copy says exactly what the
 * player has to do — aim the whole selection at a single slot.
 */
export const MULTI_CARD_ONE_SLOT_REASON =
  'A multi-card play must land in one slot — move the whole selection over a single timeline slot.';

/**
 * The toast shown when a play gesture carries a moment together with another
 * card.
 *
 * A moment is its own single-card play (never stacked with figures or another
 * moment: RISE-0MWR1A414003RSF3 AC4), but it joins the pending hand selection
 * like any other card so a group of moments (or a mixed clog) can be
 * **discarded** in one action (RISE-0MY63YK7H0082GWW AC1/AC3). A play is
 * therefore refused whole — never silently narrowed to the moment or to the
 * spirits — and the copy names the two ways forward.
 */
export const MIXED_MOMENT_PLAY_REASON =
  'A moment is always played alone — select it by itself to play it, or discard the selection.';

/**
 * The toast naming **both** destinations of a dragged timeline stack
 * (RISE-0MWJNMYZ4002CK5V, RISE-0MWKLL30H008RCHX).
 *
 * A stack has exactly two drop destinations — an adjacent completely-empty slot,
 * which moves it, and the player's face-up discard pile, which retires it.
 * Naming both keeps a refused release from looking like a broken drag, and stops
 * either gesture reading as the only thing a stack can do.
 */
export const TIMELINE_STACK_DESTINATION_REASON =
  'A timeline stack moves to an adjacent empty slot or retires to your discard pile.';

/**
 * The direction a context menu's *Move up* / *Move down* action moves a stack
 * (RISE-0MWO84FJP0019WPR).
 *
 * `up` is the **later** adjacent timeline slot — a higher index, which is
 * drawn to the **right** (moving a stack from slot 3 into slot 4, a later time
 * period) — and `down` the **earlier** one, drawn to the **left** (an earlier
 * time period), matching the menu model's labels and the producer's correction
 * recorded on the parent item (RISE-0MWJNMYZ4002CK5V). The menu never offers a
 * direction with no legal adjacent slot, but the dispatch still validates the
 * single step so a stale menu can never move a stack two slots.
 */
export type StackMoveDirection = 'up' | 'down';

/**
 * The toast for a menu action aimed at a side the player cannot act on.
 *
 * Only player hand cards and player timeline stacks offer a menu, so this is
 * defence in depth: a stale or forged request rejects like any other refused
 * menu action rather than moving an adversary stack.
 */
export const MENU_STACK_NOT_PLAYER_REASON =
  'You can only act on your own timeline stack.';

/**
 * One `discard`-destination disposal captured before the settled repaint
 * (RISE-0MW3MIV5U0031FK9 AC1/AC2).
 *
 * Under `instantFaceOff` the settled repaint removes every disposed card from
 * the board, so a disposal flight has to hold the card's **own** sprite from
 * **before** that repaint — detached from the renderer's tracked set so the
 * repaint cannot destroy it — together with the board position it was standing
 * on, which is where the flight starts.
 */
interface CapturedDisposal {
  /** The side that owns the card: its own discard pile receives it (AC6). */
  readonly side: BoardSide;
  /** The disposed card's id — the rules' own disposal record (AC2). */
  readonly cardId: string;
  /** The detached board sprite the flight animates and destroys on landing. */
  readonly target: RisingCardTarget;
  /** The board position the card fought on (the flight's source, AC9). */
  readonly source: { x: number; y: number };
}

/**
 * One retired timeline card captured for its flight to the adversary discard
 * pile (RISE-0MWKLL48T000UUOO).
 *
 * A retire empties the whole stack in its slot, so the settled repaint removes
 * every member; the flight therefore holds each card's own board sprite (or a
 * disposable ghost when the sprite is already gone) together with the position
 * it stood on, mirroring {@link CapturedDisposal}.
 */
interface RetiredCardFlight {
  /** The retired card's id. */
  readonly cardId: string;
  /** The sprite/ghost the flight animates and destroys on landing. */
  readonly target: RisingCardTarget;
  /** The board position the card was retired from (the flight's source). */
  readonly source: { x: number; y: number };
}

/** Data attached to a draggable hand card. */
export interface HandDragData {
  readonly kind: 'hand';
  readonly handIndex: number;
  readonly spiritId: string;
}

/**
 * Data attached to a draggable **board stack** — the player's stack in a
 * timeline slot (RISE-0MWJNMYZ4002CK5V, RISE-0MWKLL30H008RCHX).
 *
 * One payload carries **both** timeline gestures: the stack moves as a unit
 * when it is released on an adjacent, completely-empty slot, and retires as a
 * whole when it is released on the player's discard pile. The **drop zone** —
 * never the payload — decides which action a release means, so there is one
 * drag shape, one narrowing helper and one legality seam per destination, and
 * the drop highlight, the drop acceptance and the click rejection cannot
 * disagree about which gesture a position offers.
 *
 * The payload names the **source slot** (the stack moves as a unit, so every
 * member is carried by the one transition) and the picked-up card, so a pickup
 * can notice a sprite whose card has left the timeline.
 */
export interface BoardStackDragData {
  readonly kind: 'board-stack';
  readonly slotIndex: number;
  readonly spiritId: string;
}

/** Any draggable card in the scene (a hand card or a timeline stack). */
export type RisingDragData = HandDragData | BoardStackDragData;

/** Narrow a drag payload to a hand card. */
export function isHandDragData(
  data: RisingDragData | undefined,
): data is HandDragData {
  return data?.kind === 'hand';
}

/** Narrow a drag payload to a timeline stack. */
export function isBoardStackDragData(
  data: RisingDragData | undefined,
): data is BoardStackDragData {
  return data?.kind === 'board-stack';
}

/** Drop-zone data attached to a registered drop target: a board slot index, the discard zone, or the player's hand row. */
export type RisingDropZoneData = number | 'discard' | 'hand-row';

/**
 * The settled outcome of one immediate face-off action (both flag mechanics,
 * RISE-0MVM8CS9S004ADDS / RISE-0MVPXOD4E009V20N).
 */
interface ProgressiveCascade {
  /** The state with the cascade folded in (and the round normalized). */
  readonly next: RisingState;
  /** The pure per-step resolution (the presentation and transcript input). */
  readonly resolution: ImmediateFaceOffResolution;
  /** The end-condition evaluation after the action. */
  readonly evaluation: ProgressiveEndConditionEvaluation;
  /** Whether the match ended (the state is `game-over`). */
  readonly over: boolean;
}

/**
 * One contested placement's presentation, driven by the controller's single
 * contested-placement sequenced routine (RISE-0MWMRBSHP003UMNO, parent AC4 /
 * producer Q3=B).
 *
 * The routine owns the **order** — pre-resolution pairing repaint → placement
 * motion (when the side presents one) → hold → settled repaint → cascade beats
 * — so `commitPlay` and `startProgressiveAdversaryTurn` cannot drift apart
 * again. A caller supplies only what is genuinely per-side: how the play lands,
 * which state choke point settles it, and how the round is handed on.
 */
interface ContestedPlacementSequence {
  /**
   * The pre-resolution pairing: the board the rules produced for the play,
   * with the attacker beside its defender on the contested slot. Painted
   * before the settled outcome so the face-off is seen before it resolves.
   */
  readonly placed: RisingState;
  /** The settled rules resolution the sequence presents (already folded). */
  readonly cascade: ProgressiveCascade;
  /**
   * The `discard`-destination losers captured **before** the pairing repaint,
   * so each disposal can fly from the position it fought on.
   */
  readonly disposalFlights: ReadonlyMap<number, readonly CapturedDisposal[]>;
  /**
   * Apply the settled state — and only it — through the side's state choke
   * point: the pending `PlaceSpiritCommand` (one undo step) for the player, or
   * `applyState` for an adversary round. Either way it raises the round
   * boundary and the settle notification exactly once, at the landing.
   */
  readonly settle: () => void;
  /**
   * Hand the round on at the cascade's release beat, keeping the current kind:
   * the adversary through `onRoundCompleted`, the player through
   * `notifyTurnSettled`.
   */
  readonly onContinue: () => void;
  /**
   * The side's placement motion, for a side that presents one: the adversary's
   * in-hand turn-over then face-up slide, or the player's contested hand → slot
   * flight (RISE-0MWMGCNPA0009ZTW). Called with the landing hook the hold opens
   * from; returns whether a flight started, so a missing sprite degrades to the
   * settled repaint. Omitted when the side has no contested flight — the
   * sequence then settles on the commit tick, with no added hold delay.
   */
  readonly presentPlacement?: (onLanding: () => void) => boolean;
}

/**
 * The fields of a pointer event the secondary-button wiring reads.
 *
 * A `Phaser.Input.Pointer` satisfies this shape; so does a test double. The
 * gating is expressed against this minimal surface so it can be unit-tested
 * without a live scene (`RISE-0MWO84ESU0088F0P` AC4).
 */
interface PointerButtonFields {
  readonly button?: unknown;
  readonly wasTouch?: unknown;
  readonly primaryDown?: unknown;
  readonly rightButtonDown?: () => unknown;
}

/** Read the button fields from a pointer-like value, tolerating `undefined`. */
function pointerButtonFields(pointer: unknown): PointerButtonFields {
  return typeof pointer === 'object' && pointer !== null
    ? (pointer as PointerButtonFields)
    : {};
}

/**
 * Whether a pointer event is a **secondary** (right-button) press.
 *
 * Phaser sets `button` to the native `MouseEvent.button` (`2` for the right
 * button). On macOS a control-click reports the primary button but sets the
 * secondary `buttons` bit and clears `primaryDown`, so the button-bit check is
 * honoured too. Touch is never secondary — right-click is a mouse/pen gesture
 * only (`RISE-0MWO84ESU0088F0P` AC4).
 */
export function isSecondaryPointerEvent(pointer: unknown): boolean {
  const fields = pointerButtonFields(pointer);
  if (fields.wasTouch === true) return false;
  if (fields.button === 2) return true;
  const rightDown =
    typeof fields.rightButtonDown === 'function' && fields.rightButtonDown() === true;
  return fields.primaryDown === false && rightDown;
}

/**
 * Whether a pointer event is a **primary** (left-button / touch) press.
 *
 * Every gesture — drag pickup, hand selection, slot/discard/deck clicks and
 * stack arming — is gated on this predicate, so a secondary press can never
 * start one (`RISE-0MWO84ESU0088F0P` AC4). A pointer without button fields
 * (a synthetic event or a test double) is treated as primary, matching Phaser's
 * `button` default of `0`.
 */
export function isPrimaryPointerEvent(pointer: unknown): boolean {
  const fields = pointerButtonFields(pointer);
  if (fields.wasTouch === true) return true;
  if (typeof fields.button === 'number' && fields.button !== 0) return false;
  if (isSecondaryPointerEvent(pointer)) return false;
  return true;
}

/** Where a pointer pressed, in viewport (client) coordinates. */
export interface PointerScreenPosition {
  /** Pointer X in viewport (client) coordinates. */
  readonly screenX: number;
  /** Pointer Y in viewport (client) coordinates. */
  readonly screenY: number;
}

/**
 * The viewport (client) position a DOM menu must open at.
 *
 * The native `MouseEvent.clientX/clientY` is the coordinate the menu's clamp
 * uses, so the pointer's game-space `x/y` is only a fallback for a synthetic
 * event (or a non-mouse pointer) that carries no native client coordinates.
 */
export function pointerScreenPosition(pointer: unknown): PointerScreenPosition | null {
  const fields = typeof pointer === 'object' && pointer !== null
    ? (pointer as {
      readonly event?: { readonly clientX?: unknown; readonly clientY?: unknown } | null;
      readonly x?: unknown;
      readonly y?: unknown;
    })
    : {};
  const clientX = fields.event?.clientX;
  const clientY = fields.event?.clientY;
  if (typeof clientX === 'number' && Number.isFinite(clientX)
    && typeof clientY === 'number' && Number.isFinite(clientY)) {
    return { screenX: clientX, screenY: clientY };
  }
  if (typeof fields.x === 'number' && Number.isFinite(fields.x)
    && typeof fields.y === 'number' && Number.isFinite(fields.y)) {
    return { screenX: fields.x, screenY: fields.y };
  }
  return null;
}

/** A scene-space point a drag was released at (the pointer's drop position). */
export interface RisingDropPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * The scene-space drop point a drag payload's `pointer` carries, or
 * `undefined` when there is no pointer (a programmatic/click path or a test
 * double without one).
 *
 * The pointer's world position is the coordinate space the dragged sprite
 * lives in, so it wins; the game-space `x`/`y` is the fallback for a synthetic
 * pointer without world coordinates — the same precedence the hand-reorder
 * target uses.
 */
export function pointerDropPoint(pointer: unknown): RisingDropPoint | undefined {
  if (typeof pointer !== 'object' || pointer === null) return undefined;
  const fields = pointer as {
    readonly worldX?: unknown;
    readonly worldY?: unknown;
    readonly x?: unknown;
    readonly y?: unknown;
  };
  const x = typeof fields.worldX === 'number' ? fields.worldX : fields.x;
  const y = typeof fields.worldY === 'number' ? fields.worldY : fields.y;
  if (typeof x !== 'number' || !Number.isFinite(x)) return undefined;
  if (typeof y !== 'number' || !Number.isFinite(y)) return undefined;
  return { x, y };
}

/**
 * Where a dragged board stack was released: the pointer's drop position and
 * the stack member it held, when known.
 */
export interface StackDropOrigin {
  /** The pointer's release position in scene space. */
  readonly point: RisingDropPoint;
  /** The stack member the pointer held at release, when known. */
  readonly cardId?: string;
}

/** The gesture handlers a card face's pointer wiring calls. */
export interface CardPointerHandlers {
  /** A primary press: begin the click/drag gesture. */
  readonly onPrimaryDown?: () => void;
  /** A primary release: complete the click gesture. */
  readonly onPrimaryUp?: () => void;
  /** A secondary press: request the card's context menu at the pointer. */
  readonly onSecondaryDown?: (pointer: unknown) => void;
}

/**
 * Wire one card face's pointer handlers, gating every gesture on its button.
 *
 * The wiring discriminates the pressed button **before** the gesture, so a
 * right-click can never reach the selection, drag or stack-arming paths
 * (`RISE-0MWO84ESU0088F0P` AC4). A secondary press calls
 * {@link CardPointerHandlers.onSecondaryDown} only; the following release is
 * swallowed (even if the platform reports it as primary, as a macOS
 * control-click can), so toggling the hand selection needs a fresh primary
 * press.
 *
 * The wiring lives here rather than in the view because it is the same for a
 * hand face and a board card face: only the handlers differ.
 */
export function wireCardPointerHandlers(
  sprite: Phaser.GameObjects.GameObject,
  handlers: CardPointerHandlers,
): void {
  let secondaryPressed = false;

  sprite.on('pointerdown', (pointer: unknown) => {
    if (isSecondaryPointerEvent(pointer)) {
      secondaryPressed = true;
      handlers.onSecondaryDown?.(pointer);
      return;
    }
    secondaryPressed = false;
    if (isPrimaryPointerEvent(pointer)) handlers.onPrimaryDown?.();
  });

  if (!handlers.onPrimaryUp) return;
  sprite.on('pointerup', (pointer: unknown) => {
    if (secondaryPressed || !isPrimaryPointerEvent(pointer)) {
      // A secondary release (or the release that closes a secondary press)
      // ends the right-click; it must never complete a click gesture.
      secondaryPressed = false;
      return;
    }
    handlers.onPrimaryUp?.();
  });
}

/** Options accepted by {@link TheRisingTurnController}. */
export interface RisingTurnControllerOptions {
  /** The Phaser scene that owns the board. */
  readonly scene: Phaser.Scene;
  /** The board renderer (draw deck/board/hand views). */
  readonly renderer: TheRisingRenderer;
  /** The card animator (deal/place/reject/sweep). */
  readonly animator: TheRisingAnimator;
  /** Read the current game state. */
  readonly getState: () => RisingState;
  /** Write a new game state (the scene's `risingState`). */
  readonly setState: (state: RisingState) => void;
  /** HUD container used to parent overlay objects (optional). */
  readonly panel?: Phaser.GameObjects.Container | null;
  /** Called whenever the board reaches a settled state (the rules publisher). */
  readonly onStateSettled?: (turn: number, phase: string) => void;
  /**
   * Called after a player action settles (a draw or a play that does not
   * resolve a contest). The scene's round loop uses this callback to start the
   * adversary turn only after a cascade presentation completes (AC1).
   */
  readonly onSpiritTurnSettled?: (state: RisingState) => void;
  /**
   * Called once a full round has completed — the adversary has drawn or played
   * and the turn has settled. For a cascade this fires at the delayed release
   * beat (after the presentation); the scene never autosaves here — it
   * autosaves on settle (`onStateSettled`), so a quit during the presentation
   * window keeps the resolved state (AC3).
   */
  readonly onRoundCompleted?: (state: RisingState) => void;
  /**
   * Called once the cascade presentation releases its gate — the final beat
   * landed and player input, the auto adversary turn and undo/redo re-enable
   * (AC4/Q1A).
   */
  readonly onResolutionSequenceReleased?: () => void;
  /**
   * Called once the match ends — a side can make no legal action (immobility).
   * The scene uses this to show the game-over modal and clear the finished
   * session's checkpoint (AC3).
   */
  readonly onGameEnd?: (state: RisingState) => void;
  /** Optional transcript recorder; every key action is recorded when present. */
  readonly transcript?: TheRisingTranscriptRecorder;
  /**
   * Optional game-event emitter handle (the scene's `this.gameEvents`). When
   * present, The Rising's typed events are emitted through the shared
   * record-and-emit helper alongside the transcript (parent AC3/AC4).
   */
  readonly gameEvents?: GameEventEmitter;
  /** Optional shared undo/redo manager (a fresh one is created by default). */
  readonly undoRedo?: UndoRedoManager;
  /**
   * Called when a secondary-button press resolves to a live player card.
   *
   * The request carries the freshly-built menu model and the pointer's
   * viewport position; the scene paints it through the menu view
   * (`RISE-0MWO84ESU0088F0P` AC1/AC2/AC5). Without a handler a right-click is
   * inert — the scene-integration item installs it.
   */
  readonly onContextMenu?: (request: ContextMenuRequest) => void;
  /**
   * Ask the player to confirm a player-initiated contested placement before
   * the play commits (RISE-0MXUB0TD90093OOV). Called with the rules-sourced
   * contest request; resolves `true` for Yes and `false` for No. Without the
   * hook the play proceeds directly (headless harnesses keep the existing
   * direct sequence).
   */
  readonly onFaceOffConfirmation?: (
    request: FaceOffConfirmationRequest,
  ) => Promise<boolean> | boolean;
}

/**
 * The rules-sourced request passed to {@link RisingTurnControllerOptions.onFaceOffConfirmation}.
 */
export interface FaceOffConfirmationRequest {
  /** The contested board slot the play targets. */
  readonly slotIndex: number;
  /** The ids of the cards the player is placing. */
  readonly playedCardIds: readonly string[];
  /** The player's contributing support for the prospective contest. */
  readonly playerSupport: SupportBonus;
  /** The adversary's contributing support for the prospective contest. */
  readonly adversarySupport: SupportBonus;
}

/**
 * The hand positions compatible with a selection — the pure decision behind
 * the hand compatibility highlight (RISE-0MWBXAM3N004S0ZJ AC1/AC2).
 *
 * A hand card is compatible when its adult window overlaps **every** selected
 * card's adult window, decided by the coexistence rule's single overlap
 * definition ({@link adultWindow} / {@link adultWindowsOverlap} in
 * `../TheRisingContent`). Selected cards are **never** reported — they carry
 * their own grouped selection highlight — and a card whose window cannot be
 * resolved (an unknown id) never matches, so the presentation can never
 * advertise a card the rules could not co-place.
 *
 * Pure and renderer-free so the highlight can be unit-tested without a scene:
 * nothing here reads Phaser state; the caller repaints from the result.
 *
 * @param hand            The player's hand (spirit/adversary ids, in hand order).
 * @param selectedIndexes The currently selected hand positions.
 * @returns The compatible, non-selected hand positions, in hand order.
 */
export function compatibleHandIndexes(
  hand: readonly string[],
  selectedIndexes: readonly number[],
): number[] {
  if (selectedIndexes.length === 0) {
    return [];
  }
  const selected = new Set(selectedIndexes);
  const selectedWindows: AdultWindow[] = [];
  for (const index of selectedIndexes) {
    const window = index >= 0 && index < hand.length ? adultWindow(hand[index]!) : null;
    if (!window) {
      // An unresolvable selection vintage never highlights — the player cannot
      // be told a card "can be placed with" a card that has no window.
      return [];
    }
    selectedWindows.push(window);
  }
  const compatible: number[] = [];
  hand.forEach((spiritId, index) => {
    if (selected.has(index)) {
      return;
    }
    const window = adultWindow(spiritId);
    if (window && selectedWindows.every((other) => adultWindowsOverlap(window, other))) {
      compatible.push(index);
    }
  });
  return compatible;
}

/**
 * How one legal free draw is applied and presented (RISE-0MXN5P4SS004IK3H).
 *
 * The click path and the turn-start automatic draw share one implementation, so
 * the two can never drift on what a draw does: the rules transition, the
 * recorded `draw` event, the deal presentation and the settle cadence are one
 * path. Only the two caller-specific choices are parameters.
 */
export interface PerformDrawOptions {
  /**
   * Report a boundary refusal (hand at `HAND_CAP`, empty deck) through the
   * rejection toast instead of staying silent.
   *
   * `false` for the manual deck click, whose refusal must be audible (a silent
   * click reads as a dead deck). `true` for the automatic turn-start draw,
   * where the cap and the empty deck are ordinary states: the turn simply opens
   * without a card (parent A3), so nothing is refused and nothing is toasted.
   */
  readonly silentAtBoundaries: boolean;
  /**
   * Park the drawn state in the `draw` phase and keep the turn open, rather
   * than letting the draw settle the round.
   *
   * Defaults to {@link getDrawAndPlay} — the draw-and-play rule. The turn-draw
   * ruleset passes `true` so a turn opens as **draw, then act or pass**
   * (parent RISE-0MXN027SG002QVJ9 AC5: turn-draw on parks a drawn turn in the
   * `draw` phase even with draw-and-play off).
   */
  readonly parkDrawnTurn?: boolean;
}

/**
 * Drives every interactive action in 1916: The Rising.
 *
 * Construct once per scene; call {@link attach} to install the input wiring,
 * then the scene's update path (or a test) calls the public `handle*` methods.
 */
export class TheRisingTurnController {
  /** The shared undo/redo history for plays. */
  public readonly undoRedo: UndoRedoManager;

  /**
   * The selected hand positions, in hand order (empty when nothing is
   * selected).
   *
   * The **multi-card selection model** (RISE-0MVSRUFHX004YPO6, parent AC5):
   * clicking a hand card toggles it in and out of this set, so the player can
   * gather two or more cards and lay them together as one action. Every
   * consumer — the grouped highlight, the legal-slot highlights, the drag fan
   * and the play the rules validate — reads this one list, so the gesture, the
   * hover and the landed stack can never disagree.
   */
  private selection: number[] = [];

  /**
   * The **pressed** (most recently selected) hand index, or `null`.
   *
   * The historical single-selection accessor, kept as a view over
   * {@link selection}: reading it yields the last-added card, and assigning to
   * it replaces the whole selection with that one card (or clears it with
   * `null`). Callers that only ever select one card therefore behave exactly
   * as before.
   */
  public get selectedHandIndex(): number | null {
    return this.selection.length > 0
      ? this.selection[this.selection.length - 1]!
      : null;
  }

  public set selectedHandIndex(value: number | null) {
    this.selection = value === null ? [] : [value];
  }

  /** The selected hand positions, in hand order (a copy). */
  public get selectedHandIndexes(): readonly number[] {
    return [...this.selection];
  }

  /** How many hand cards are currently selected. */
  public get selectionCount(): number {
    return this.selection.length;
  }

  /**
   * The timeline slot whose **whole** stack is selected, or `null` when none is
   * selected (RISE-0MWKLL30H008RCHX).
   *
   * This is the retire gesture's name for the one timeline selection
   * ({@link getSelectedBoardStackSlot}): a stack is selected once and its
   * **destination** then decides the action — a highlighted adjacent empty slot
   * moves it, the discard pile retires it. There is no second, competing
   * selection, so the two gestures can never contradict each other.
   */
  public get selectedTimelineSlot(): number | null {
    return this.selectedBoardStack;
  }

  /**
   * The multi-card drag fan currently held by the pointer, or `null`.
   *
   * Present only while a drag that started on a selected card is in flight;
   * the members are the selection's hand sprites (including the pressed card).
   */
  private dragFan: readonly DragFanMember[] | null = null;

  /** The current UI interaction mode. */
  public uiPhase: RisingUiPhase = 'idle';

  /**
   * The player board-stack slot currently selected for a move, or `null`
   * (RISE-0MWJNMYZ4002CK5V).
   *
   * Mutually exclusive with the hand {@link selection}: selecting a board stack
   * clears the hand selection, and selecting hand cards clears this. While set,
   * the adjacent completely-empty slots are highlighted as move targets and the
   * stack carries a selection outline; both a tap on a target and a drop on it
   * commit the same `move-timeline-card` transition.
   */
  private selectedBoardStack: number | null = null;

  /**
   * The retired conversation overlay handle. Always `null` — the confirmed
   * loop has no conversation UI (AC4); kept so callers probe fail closed.
   */
  public conversation: null = null;

  /**
   * The most recent **immediate** (`progressiveFaceOff` / `instantFaceOff`)
   * resolution, or `null` before the first.
   *
   * Written whenever a placement forms a contested slot and the cascade
   * resolves; carries the ordered per-step records the presentation replays.
   */
  public lastImmediateResolution: ImmediateFaceOffResolution | null = null;

  /**
   * Whether the gated end-of-round presentation is currently playing (AC3).
   *
   * Set when a board resolution is committed and cleared only on the final
   * beat of the gated timeline; while true, player input (draw, select, play,
   * undo/redo) is refused and the auto adversary turn is held back.
   */
  public get isResolutionSequencePlaying(): boolean {
    return this.resolutionSequenceActive;
  }

  /**
   * Whether the HUD End turn button should be enabled
   * (RISE-0MXN5P81T0097O33 AC3/AC7).
   *
   * Enabled exactly when the turn-draw flag is on and it is the player's turn
   * (`idle` or `draw`, not game over) with an idle UI phase and no draw,
   * discard or retire presentation or end-of-round resolution sequence in
   * flight. It does not depend on whether a placement or discard is legal —
   * the player may always pass.
   */
  public get isEndTurnEnabled(): boolean {
    if (!getTurnDraw()) return false;
    const state = this.getState();
    return isEndTurnGateOpen({
      phase: state.phase,
      gameOver: state.gameOver,
      uiPhase: this.uiPhase,
      resolutionSequenceActive: this.resolutionSequenceActive,
      drawPresentationActive: this.drawPresentationActive,
      discardPresentationActive: this.discardPresentationActive,
      retirePresentationActive: this.retirePresentationActive,
    });
  }

  /**
   * Whether a hand-drag fan is currently in flight.
   *
   * Read by the renderer's hover router to suppress the board-card raise while
   * a drag owns depth, so the drag fan and the legal-slot glow/chevron are never
   * covered (RISE-0MW11SN8O005WV49 AC4). Public and read-only: the renderer
   * duck-types it off the scene, exactly as it reads the optional tooltip
   * manager.
   */
  public get isCardDragInFlight(): boolean {
    return this.dragInFlight;
  }

  /**
   * True from a hand drag's start to its end (see {@link isCardDragInFlight}).
   *
   * Tracked explicitly rather than inferred from the multi-card fan: a
   * one-card drag has no fan but still owns depth, so it must suppress the
   * hover raise just the same (RISE-0MW11SN8O005WV49 AC4).
   */
  private dragInFlight = false;

  private resolutionSequenceActive = false;
  private pendingResolutionContinuation: (() => void) | null = null;
  /**
   * True while the drawn-card flight/reveal presentation is playing.
   *
   * The player's draw now defers the settle until the whole presentation
   * completes (so the adversary's repaint cannot destroy the in-flight card),
   * which opens a short window while the rules phase is still `draw`. This
   * gate keeps a second draw out of that window, preserving the round order
   * (draw → adversary round) that the rules state machine and the existing
   * interaction tests rely on. Presentation-only: no rules state is touched.
   */
  private drawPresentationActive = false;

  /**
   * The rules turn number {@link autoDrawForTurn} last drew for, or `null`
   * before the first automatic draw.
   *
   * The idempotence key of the turn-start draw (RISE-0MXN5P4SS004IK3H AC3): a
   * draw never advances `turn`, so a repeated call, a repaint, a resumed
   * checkpoint or two turn-boundary callbacks in one frame all see the same
   * key and draw nothing a second time.
   */
  private autoDrawnTurn: number | null = null;

  /**
   * True while a discarded card's flight to the player's discard pile is
   * playing (RISE-0MW3MGTLS004TFFE AC4).
   *
   * The discard commits the hand/pile change immediately but defers the
   * settle (`end-turn`) to the flight's landing, so for the length of the
   * flight the rules are in the transient `discard` phase. This gate keeps a
   * second discard out of that window (mirroring
   * {@link drawPresentationActive}) and holds undo/redo until the landing, so
   * the settle can never be applied over a history navigation. Presentation
   * only: no rules state is touched.
   */
  private discardPresentationActive = false;

  /**
   * True while a retired stack's flight to the player's discard pile is
   * playing (RISE-0MWKLL30H008RCHX).
   *
   * The retire commits the board/pile change immediately but defers the settle
   * (`end-turn`) to the last flight's landing — the `commitDiscard` cadence
   * with this gate replacing {@link discardPresentationActive}. While true, a
   * second retire and undo/redo are refused, so a settle can never be applied
   * over an in-flight presentation. Presentation only: no rules state is
   * touched.
   */
  private retirePresentationActive = false;

  /**
   * Disposal flights still in the air, per owning discard pile
   * (RISE-0MW3MIV5U0031FK9 AC7).
   *
   * A pile is held for the length of its side's disposal flights — its pending
   * top card only appears once the last card of that side has landed, exactly
   * like the direct discard's hold. The gate-release beat releases anything left
   * over, so an interrupted flight can never strand a held pile.
   */
  private pendingDisposalLandings = new Map<BoardSide, number>();

  /**
   * A gate release deferred until the last cascade step's disposal flights
   * land (RISE-0MXAV59A5008X14P).
   *
   * The arena tail starts a step's disposal flights on its final beat, so when
   * the last step's stage clear settles the gate release waits for those
   * flights rather than releasing their held piles early through the safety net.
   * The release still runs once the final landing settles (and an interrupted
   * flight is covered by the safety net when it does). Consumed exactly once.
   */
  private pendingGateRelease: (() => void) | null = null;

  /**
   * True while a discard's commit application is on the board but the round has
   * not settled yet (see {@link applyState}).
   *
   * Suppresses the settle notification (autosave + `state-settled`) for that
   * transient application only, so a discard still settles exactly once — when
   * the flight lands, with the settled phase and the advanced turn — as it did
   * before the discard was animated.
   */
  private deferSettleNotification = false;

  private readonly scene: Phaser.Scene;
  private readonly renderer: TheRisingRenderer;
  private readonly animator: TheRisingAnimator;
  private readonly getState: () => RisingState;
  private readonly setState: (state: RisingState) => void;
  private readonly onStateSettled?: (turn: number, phase: string) => void;
  private readonly onSpiritTurnSettled?: (state: RisingState) => void;
  /** Called once a full round has completed (see {@link RisingTurnControllerOptions.onRoundCompleted}). */
  private readonly onRoundCompleted?: (state: RisingState) => void;
  /** The gate-release hook (see {@link RisingTurnControllerOptions.onResolutionSequenceReleased}). */
  private readonly onResolutionSequenceReleased?: () => void;
  private readonly onGameEnd?: (state: RisingState) => void;
  /** The scene's menu sink for a resolved secondary-button press. */
  private readonly onContextMenu?: (request: ContextMenuRequest) => void;
  /** The confirmation gate for player-initiated contested placements. */
  private readonly onFaceOffConfirmation?: (
    request: FaceOffConfirmationRequest,
  ) => Promise<boolean> | boolean;
  private readonly transcript: TheRisingTranscriptRecorder | null;
  /**
   * The single record-and-emit path every significant action goes through
   * (parent AC4). Holds optional recorder/emitter handles, so a headless test
   * can drive either channel alone.
   */
  private readonly eventLog: TheRisingEventLog;
  /** True while an undo/redo restores state, so history never re-emits events. */
  private historyReplay = false;
  private readonly rosterById: ReadonlyMap<string, Spirit>;
  private readonly adversaryById: ReadonlyMap<string, Adversary>;

  private dragManager: DragDropManager | null = null;
  private registeredDraggables: Phaser.GameObjects.Container[] = [];
  /**
   * The drag data registered for each hand card sprite.
   *
   * The drag manager captures the data object at registration, so the
   * controller keeps its own index from sprite → data: the scene-level drag
   * listener needs the source hand index for the reorder preview, and a reorder
   * re-registers every sprite with its new index
   * (RISE-0MWCQA5VB003H029 AC3).
   */
  private readonly handDragData = new Map<Phaser.GameObjects.Container, HandDragData>();
  /**
   * The drag data registered for each **board stack** sprite
   * (RISE-0MWKKHOJD006J5JW, RISE-0MWKLL30H008RCHX). **Every** member of a
   * player stack is a drag handle for **both** timeline gestures — a move to an
   * adjacent empty slot and a retire to the discard pile — so a drag of any
   * member carries the whole stack's source slot. Re-registered with every
   * repaint like the hand cards, so a captured slot never outlives a refresh.
   */
  private readonly boardStackDragData = new Map<
    Phaser.GameObjects.Container,
    BoardStackDragData
  >();
  private boardSlots: Phaser.GameObjects.Zone[] = [];
  private drawZone: Phaser.GameObjects.Zone | null = null;
  /** The player's discard-zone hit zone (RISE-0MVLJDY46000S9I7 AC2/AC3). */
  private discardZone: Phaser.GameObjects.Zone | null = null;
  /**
   * The player hand row's drop zone (RISE-0MWCQA5VB003H029 AC1/AC2).
   *
   * Registered like any other `DragDropManager` drop target so the existing
   * `onDrop` owns the gesture; it is re-built on every repaint from the live
   * hand-row geometry and never overlaps the discard pile or the board slots.
   */
  private handRowZone: Phaser.GameObjects.Zone | null = null;
  /**
   * True while a reorder's `ReorderHandCommand` applies its state.
   *
   * `commitReorder` has already animated the hand row, so the command's
   * `applyState` must not run the full `refresh()`/`setCards` repaint — that
   * would snap the animation. The controller re-wires the lighter state (model,
   * draggables, selection, depth) itself right after (RISE-0MWCQA5VB003H029
   * AC1/AC3).
   */
  private reorderRepaintSuppressed = false;
  private gestureDragged = false;
  /**
   * True while the current drag was refused at pickup (`canPickUp` vetoed).
   *
   * A vetoed pickup already happened over the hand row, so it must be explained
   * rather than mistaken for the "put the card back" cancellation the release
   * handler suppresses (RISE-0MVN2GP71001C6M5 AC3).
   */
  private pickupVetoed = false;
  private attached = false;
  /**
   * The scene-level drag listener that keeps a multi-card fan under the
   * pointer and previews an inside-hand reorder.
   *
   * Kept by reference so {@link destroy} can remove exactly it.
   */
  private readonly onSceneDrag = (
    _pointer: Phaser.Input.Pointer,
    gameObject: Phaser.GameObjects.GameObject,
    dragX: number,
    dragY: number,
  ): void => {
    if (this.dragFan) {
      // Only the card the pointer actually holds drives the fan; any other
      // drag (the fan is one gesture) is ignored. A multi-card fan is a play,
      // never a reorder, so no insertion marker may appear (AC5).
      this.clearHandReorderPreview();
      if (this.dragFan.some((member) => member.target === gameObject)) {
        this.animator.moveDragFan(this.dragFan, { x: dragX, y: dragY });
      }
      return;
    }
    const dragged = this.handDragData.get(gameObject as Phaser.GameObjects.Container);
    if (!dragged) return;
    this.previewHandReorder(dragged.handIndex, dragX, dragY);
  };

  /**
   * The Escape-key handler: clears the pending selection.
   *
   * A multi-card selection is cleared only by an explicit cancel (Escape), by
   * toggling every card back off, or by a successful play — never by a
   * rejection, which leaves the hand and the selection untouched.
   */
  private readonly onEscape = (): void => {
    if (this.selectedBoardStack !== null) {
      this.clearBoardStackSelection();
      return;
    }
    if (this.selection.length === 0) return;
    this.clearSelection();
  };

  /**
   * Handle the engine's committed inside-hand reorder
   * (RISE-0MWCQA5VB003H029 AC1/AC3/AC4).
   *
   * `HandView.commitReorder` has already spliced its own display order and
   * emitted `cardreorder`, so this handler only applies the matching move to
   * the model (`reorderHand` on `RisingState.hand`), records it as one
   * `ReorderHandCommand` undo step, and re-wires the light state the animated
   * row did not touch. It deliberately does **not** repaint the hand: a full
   * `setCards` rebuild here would snap the reorder tween.
   */
  private readonly onHandReorder = (event: { from: number; to: number }): void => {
    const before = this.getState();
    const result = reorderHand(before.hand, event.from, event.to);
    if (!result.moved || result.movedCardId === null) return;

    const after: RisingState = { ...before, hand: result.hand };
    const command = new ReorderHandCommand(this, before, after, result.movedCardId);
    this.reorderRepaintSuppressed = true;
    try {
      this.undoRedo.execute(command);
    } finally {
      this.reorderRepaintSuppressed = false;
    }
    this.afterHandReorder(before, after);
  };

  constructor(options: RisingTurnControllerOptions) {
    this.scene = options.scene;
    this.renderer = options.renderer;
    this.animator = options.animator;
    this.getState = options.getState;
    this.setState = options.setState;
    this.onStateSettled = options.onStateSettled;
    this.onSpiritTurnSettled = options.onSpiritTurnSettled;
    this.onRoundCompleted = options.onRoundCompleted;
    this.onResolutionSequenceReleased = options.onResolutionSequenceReleased;
    this.onGameEnd = options.onGameEnd;
    this.onContextMenu = options.onContextMenu;
    this.onFaceOffConfirmation = options.onFaceOffConfirmation;
    this.transcript = options.transcript ?? null;
    this.eventLog = new TheRisingEventLog({
      recorder: this.transcript,
      emitter: options.gameEvents ?? null,
    });
    this.undoRedo = options.undoRedo ?? new UndoRedoManager();
    this.rosterById = new Map(ROSTER.spirits.map((spirit) => [spirit.id, spirit]));
    this.adversaryById = new Map(ADVERSARIES.map((adversary) => [adversary.id, adversary]));
  }

  // ── Lifecycle ───────────────────────────────────────────

  /**
   * Install the input wiring: the multi-card selection, drag-and-drop manager,
   * hand card pointer handlers, the draw-deck hit zone and the board
   * drop/click slots.
   *
   * Idempotent — a second call is a no-op.
   */
  attach(): void {
    if (this.attached) return;
    this.attached = true;

    this.dragManager = createDragDropManager({
      scene: this.scene,
      dragDistanceThreshold: 5,
      onDragStart: (payload) => {
        this.gestureDragged = true;
        this.dragInFlight = true;
        // A drag owns depth from this instant: drop any hover raise so the
        // drag fan and the legal-slot glow/chevron it advertises stay
        // visible, and keep it suppressed for the drag's lifetime
        // (RISE-0MW11SN8O005WV49 AC4).
        this.renderer.clearCardRaise();
        const data = payload.data as RisingDragData | undefined;
        const slots = data ? this.getValidDropSlots(data) : [];
        this.renderer.setBoardSlotHighlights(slots);
        // The drag carries the **whole** selection as one fan when the pressed
        // card is part of it (parent AC5): every selected card is animated
        // with the pointer, so the player sees the size and shape of the play
        // before release.
        if (isHandDragData(data)) {
          this.beginSelectionDrag(data.handIndex, payload.gameObject);
          // Lifting a card that no slot can take would otherwise look like a
          // broken drag: no highlights, and every release refused. Say why
          // straight away, before the player starts hunting for a slot
          // (RISE-0MVN2GP71001C6M5 AC3).
          if (slots.length === 0) {
            this.explainNoLegalSlot(data.spiritId);
          }
        } else if (isBoardStackDragData(data)) {
          // A stack is one unit, never a fan, so no selection drag follows it.
          this.endSelectionDrag();
          // A stack has **two** destinations — an adjacent empty slot (a move)
          // and the discard pile (a retire) — so it is only explained as having
          // nowhere to go when both seams refuse it (RISE-0MWKLL30H008RCHX).
          if (slots.length === 0) {
            const nowhere = this.boardStackDestinationRejection(data.slotIndex);
            if (nowhere !== null) this.animator.rejectPlacement(null, nowhere);
          }
        }
      },
      onDragEnd: () => {
        this.dragInFlight = false;
        this.renderer.clearBoardSlotHighlights();
        this.endSelectionDrag();
        // A board-stack selection survives a cancelled drag, so re-apply its
        // legal-target highlights; a completed move clears the selection and
        // this is a no-op (RISE-0MWJNMYZ4002CK5V).
        if (this.selectedBoardStack !== null) {
          this.renderer.setBoardSlotHighlights(
            this.getBoardStackMoveTargets(this.selectedBoardStack),
          );
        }
        // The reorder marker is transient: it must never outlive the gesture,
        // whether the release reordered, returned to the hand or went to a
        // pile (AC2).
        this.clearHandReorderPreview();
      },
      onIllegal: (payload) => {
        const data = payload.data as RisingDragData | undefined;
        if (isHandDragData(data)) {
          // A vetoed pickup is always explained. A drag that ended **without**
          // a drop target over the player's own hand row is a "put it back"
          // cancellation and stays silent. A release over a **registered drop
          // zone** is a deliberate drop attempt — the discard pile sits in the
          // same bottom band as the hand row, so without this guard a refused
          // discard drop was swallowed as a cancellation and the rules reason
          // never surfaced (RISE-0MW3UHNTF00958JQ AC5/AC6). Extracted before the
          // check so the flag never outlives the drag it belongs to.
          const vetoedAtPickup = this.pickupVetoed;
          this.pickupVetoed = false;
          const deliveredToZone = payload.zone !== undefined;
          // A release on the hand-row zone that did not move the card is the
          // "put it back" cancel: the zone exists only to make reorders work,
          // so its own refusals (own slot, multi-card fan) must stay silent
          // (RISE-0MWCQA5VB003H029 AC1/AC2). Delivered pile drops still
          // explain — the discard pile shares the bottom band.
          const returnedToHandRow = payload.zoneData === 'hand-row';
          // A timeline stack released on the hand row is a **deliberate** drop
          // attempt, not the hand's silent "put it back" cancel: both of its
          // real destinations must be named (RISE-0MWKLL30H008RCHX).
          if (
            !isBoardStackDragData(data)
            && !vetoedAtPickup
            && (returnedToHandRow || (!deliveredToZone && this.isReturnToHandRelease(payload.pointer)))
          ) {
            return;
          }
          // The reason comes from the drop zone's `illegalReason` resolver (or
          // the draggable's) via the core drag-drop payload; without one the
          // rejection falls back to the historical shake-only feedback.
          this.rejectSpirit(data.spiritId, payload.reason);
        } else if (isBoardStackDragData(data)) {
          // A refused stack gesture speaks through the same single rejection
          // seam the hand uses: a pickup veto carries its own rules reason, and
          // a release with no accepting zone names both destinations rather
          // than shaking silently (RISE-0MWJNMYZ4002CK5V,
          // RISE-0MWKLL30H008RCHX).
          this.animator.rejectPlacement(
            null,
            payload.reason ?? TIMELINE_STACK_DESTINATION_REASON,
          );
        }
      },
    });

    // Registered after the drag manager so the pressed card's position has
    // already been applied when the fan's followers are placed around it.
    this.scene.input.on('drag', this.onSceneDrag);
    this.scene.input.keyboard?.on('keydown-ESC', this.onEscape);
    // The engine's public reorder API reports a committed move; the controller
    // owns the model/history half and the light re-wire that follows it
    // (RISE-0MWCQA5VB003H029 AC1/AC3/AC4).
    this.renderer.handView.on('cardreorder', this.onHandReorder);

    this.refresh();
  }

  /** Remove all input wiring and overlay objects. Never throws. */
  destroy(): void {
    this.clearDrawZone();
    this.clearDiscardZone();
    this.clearHandRowZone();
    this.unregisterDraggables();
    this.clearBoardSlotZones();
    this.scene.input.off('drag', this.onSceneDrag);
    this.scene.input.keyboard?.off('keydown-ESC', this.onEscape);
    this.renderer.handView.off('cardreorder', this.onHandReorder);
    this.endSelectionDrag();
    this.dragInFlight = false;
    this.dragManager?.destroy();
    this.dragManager = null;
    this.attached = false;
  }

  /**
   * Repaint the board from the current state and re-install the per-sprite
   * interactivity (sprites are rebuilt on every renderer refresh).
   */
  refresh(): void {
    this.unregisterDraggables();
    this.renderer.setState(this.getState());
    this.renderer.refreshAll();
    this.rebuildDrawZone();
    this.rebuildDiscardZone();
    this.rebuildBoardSlotZones();
    this.wireBoardCardClicks();
    this.rebuildHandRowZone();
    this.wireCardInteractivity();
    // Board stacks are draggable move handles too (RISE-0MWJNMYZ4002CK5V);
    // their handlers are rebuilt with the sprites on every refresh, exactly
    // like the hand cards.
    this.registerBoardStackDraggables();
    this.reapplySelection();
  }

  /**
   * Apply a new state to the board.
   *
   * The renderer rebuilds its sprites, so the drag/drop registrations and the
   * board slot zones are re-installed around the repaint.
   *
   * The settle notification (the scene's autosave + `state-settled` emitter) is
   * skipped while {@link deferSettleNotification} is set: a discard applies its
   * own state at the commit point so the card can leave a hand row that has
   * already lost it, but the round only *settles* when the flight lands — the
   * notification belongs to that second application, so one discard still emits
   * one settle (with the settled phase and turn) and writes one autosave.
   */
  applyState(state: RisingState): void {
    const previous = this.getState();
    this.setState(state);
    if (this.reorderRepaintSuppressed) {
      // The reorder's animated row already shows this order; a full repaint
      // here would rebuild the sprites and snap the tween. Keep the renderer's
      // model in step and let `afterHandReorder` do the light re-wire.
      this.renderer.setState(state);
    } else {
      this.refresh();
    }
    this.emitRoundBoundary(previous, state);
    if (this.deferSettleNotification) return;
    this.onStateSettled?.(state.turn, state.phase);
  }

  /**
   * Emit the round boundary whenever the rules raise `state.turn`
   * ("completed rounds so far", incremented by the `end-turn` transition).
   *
   * One choke point for every commit path (player settle, adversary settle,
   * progressive settle, command undo/redo) means the boundary cannot be
   * emitted twice for one round or missed on a path that forgot to emit it.
   * Round start/end reuse the engine's `turn-started` / `turn-completed` events
   * (parent AC4); `turn` only ever rises on a redo, which re-completes the
   * round and is emitted with the `redo` event.
   */
  private emitRoundBoundary(previous: RisingState, next: RisingState): void {
    // History navigation restores a state; it is not a new round, so it never
    // re-emits the boundary of the round it replays.
    if (this.historyReplay) return;
    if (next.turn <= previous.turn) return;
    this.eventLog.turnCompleted(previous.turn, next.gameOver ? 'ended' : 'playing');
    this.eventLog.turnStarted(next.turn);
  }

  /**
   * Animate a just-played spirit from `source` to its board resting spot.
   *
   * This is the player side of the one shared placement beat. Whether the play
   * is uncontested or contested, every card flies from its captured hand
   * position through `placeOnBoard` — the same `RISING_ANIM_DURATION` slide
   * and `SPIRIT_PLACE` beat the adversary's flight uses — and a contested
   * flight ends exactly where the adversary's does: its `onLanding` hook opens
   * the `RISING_CASCADE_HOLD`, after which the settled repaint and the
   * face-off beats play. The order is therefore interim paint → flight → hold →
   * settled repaint on both sides (RISE-0MWMCVM1E005MS54), never a cascade
   * that owns or replaces the player's placement motion. Returns `false` when
   * the board sprite is missing, so the caller degrades to the settled repaint
   * instead of waiting on a flight that never runs.
   */
  animatePlacement(
    spiritId: string,
    source: { x: number; y: number } | undefined,
    onLanding?: () => void,
  ): boolean {
    const sprite = this.renderer.findSpiritSprite('board', spiritId);
    if (!sprite) return false;
    const destination = { x: sprite.x, y: sprite.y };
    if (source) {
      sprite.x = source.x;
      sprite.y = source.y;
    }
    this.animator.placeOnBoard({
      target: sprite as unknown as Phaser.GameObjects.Container,
      destination,
      // Thread the landing hook to `placeOnBoard`'s existing `onComplete`, so a
      // contested player flight ends exactly where the adversary's does: the
      // open hold, the settled repaint and the face-off beats all follow it.
      onComplete: onLanding,
    });
    return true;
  }

  /**
   * Fly a just-played player moment from its captured hand position onto its
   * target figure (RISE-0MY6NIPGX0072ZSP).
   *
   * Runs through the animator's **one** named moment-flight entry point
   * (`placeMomentOnBoard`), which is `placeOnBoard` underneath: the same
   * `RISING_ANIM_DURATION` slide and `SPIRIT_PLACE` beat as every placement on
   * both sides, so the rules state settles independently of the fire-and-forget
   * tween. The board sprite is located by moment id **after** the repaint that
   * paints it; when the sprite is missing the method returns `false` and the
   * settled repaint stands alone — nothing ever waits on the flight.
   *
   * @param momentId the played moment's id.
   * @param source the moment's captured hand position; omitted when the hand
   *        row could not resolve it, in which case the sprite simply flies
   *        from its painted (destination) position.
   * @returns whether a flight was started.
   */
  animateMomentPlacement(
    momentId: string,
    source: { x: number; y: number } | undefined,
  ): boolean {
    const sprite = this.renderer.findSpiritSprite('board', momentId);
    if (!sprite) return false;
    const destination = { x: sprite.x, y: sprite.y };
    if (source) {
      sprite.x = source.x;
      sprite.y = source.y;
    }
    this.animator.placeMomentOnBoard({
      target: sprite as unknown as Phaser.GameObjects.Container,
      destination,
    });
    return true;
  }

  /**
   * Animate a drawn card being dealt from the draw deck into the hand.
   *
   * The drawn card — **a figure or a moment**, both kinds fly — is presented
   * face-down for the flight (a shared card-back overlay) and flips face-up in
   * place once it lands, with the reveal beat playing at the flip's start
   * (RISE-0MVCFRD8I007Z1W3 AC1). The hand sprite is located by id through
   * {@link TheRisingRenderer.findSpiritSprite}, which resolves a moment's
   * `hand-moment-<id>` face as well as a figure's `hand-spirit-<id>` one
   * (RISE-0MWT53JRE0080EAK AC3); both are revealed by the same id-keyed
   * overlay swap, so a moment needs no second reveal idiom. Under reduced
   * motion the card snaps — no flight and no flip — and the animator plays the
   * deal + reveal beats itself. A missing hand sprite degrades to a no-op
   * flight: `onComplete` fires immediately, so the state still settles.
   */
  animateDeal(
    cardId: string,
    source: { x: number; y: number } | undefined,
    onComplete?: () => void,
  ): void {
    const sprite = this.renderer.findSpiritSprite('hand', cardId);
    if (!sprite) {
      onComplete?.();
      return;
    }
    const destination = { x: sprite.x, y: sprite.y };
    if (source) {
      sprite.x = source.x;
      sprite.y = source.y;
    }
    const card = sprite as unknown as Phaser.GameObjects.Container;
    // Face-down presentation for the flight only (the flip midpoint restores
    // the face). Reduced motion keeps the card face-up and never overlays it.
    if (!this.animator.reducedMotion) {
      this.renderer.showSpiritCardBack(card, cardId);
    }
    this.animator.dealFromMarket({
      target: card,
      source: source ?? destination,
      destination,
      reveal: true,
      onReveal: () => this.renderer.showSpiritFace(card, cardId),
      onComplete,
    });
  }

  /**
   * Animate a drawn adversary card flying from the adversary deck centre into
   * its hand — a flight with no flip (RISE-0MVCFRD8I007Z1W3 AC3).
   *
   * The card lands in whatever mode the renderer currently paints that hand
   * (face-down by default), never forcing faces; the handle/name lookups are
   * mode-agnostic so a mid-flight Debug Tools reveal rebuild simply ends the
   * tween (missing sprite = no-op).
   */
  animateAdversaryDeal(adversaryId: string, source: { x: number; y: number }): void {
    const sprite = this.renderer.findAdversarySprite(adversaryId);
    if (!sprite) return;
    const destination = { x: sprite.x, y: sprite.y };
    sprite.x = source.x;
    sprite.y = source.y;
    this.animator.dealAdversaryCard({
      target: sprite as unknown as Phaser.GameObjects.Container,
      source,
      destination,
    });
  }

  /**
   * Capture where an adversary's hand card sits **before** the repaint, so the
   * beat that presents it (a placement flight, or a discard flight) can start
   * where the player just saw it (RISE-0MVN2IDVL002NA9C AC1,
   * RISE-0MW3MIO0F003BLPL AC1).
   *
   * The rendered hand sprite is the source of truth — it is what the player
   * just saw in the hand row. When that sprite is unavailable (a repaint
   * between the decision and the presentation, a stubbed renderer) the hand
   * row's own layout anchors stand in, so a flight always has a start point and
   * never begins at the destination (which would teleport the card).
   */
  private captureAdversaryPlacementSource(adversaryId: string): { x: number; y: number } {
    const sprite = this.renderer.findAdversarySprite(adversaryId);
    if (sprite) return { x: sprite.x, y: sprite.y };
    const handIndex = this.getState().adversaryHand.indexOf(adversaryId);
    const base = handIndex >= 0
      ? this.renderer.adversaryHandView.getBasePosition(handIndex)
      : undefined;
    if (base) return { x: base.x, y: base.y };
    const layout = this.renderer.getLayout();
    return { x: layout.adversaryHand.center.x, y: layout.adversaryHand.center.y };
  }

  /**
   * Present an adversary's placement: turn the played card over **in its
   * hand**, then slide it face-up from the hand to the slot it chose
   * (RISE-0MVN2IDVL002NA9C, re-ordered by RISE-0MWBX68GF0066W77 AC1).
   *
   * Runs **after** `applyState`, so it animates the freshly painted board
   * sprite (never a stale one) and is fire-and-forget for an empty-slot
   * placement: nothing there gates `onRoundCompleted` or the progressive
   * cascade cadence. A contested placement instead passes a landing hook that
   * the shared contested-placement sequencer opens its hold (and, after it, the
   * settled repaint and the face-off beats) from — the
   * flight's completion (`placeAdversaryOnBoard`'s `onComplete`, which the
   * animator runs only after the in-hand turn-over **and** the slide have
   * both finished) is the landing beat (RISE-0MVXBSR4I008N0PF AC1/AC2,
   * RISE-0MWMRBSHP003UMNO).
   *
   * The hand's mode is read **now** (not cached), so the dev-only "Reveal AI
   * Cards" toggle that flipped the hand mid-round is honoured: a revealed hand
   * flies face-up with no flip and never gets a card back forced onto it.
   *
   * @param adversaryId the adversary card that was played.
   * @param slotIndex the slot the rules recorded for that play.
   * @param source the card's captured hand position (always available: the
   *        hand-row anchors are the fallback), so the flight never starts at
   *        the destination and teleport the card.
   * @param onLanding the hook run when the flight lands (`onComplete`); the
   *        shared contested-placement sequencer opens its face-off hold from
   *        it, so the settled state and the cascade beats follow at the hold's
   *        beat (RISE-0MVXBSRH4005HTCD). Omitted for the empty-slot
   *        fire-and-forget flight.
   * @returns whether a flight was started; `false` when the played card's
   *          sprite is unavailable, so the caller degrades to the settled
   *          repaint instead of waiting on a flight that never happens.
   */
  private animateAdversaryPlacement(
    adversaryId: string,
    slotIndex: number,
    source: { x: number; y: number },
    onLanding?: () => void,
  ): boolean {
    // Locate by card id first: an immediate cascade can shift the timeline
    // between the decision and the presentation, so the slot is a fallback.
    const located = this.renderer.findBoardCardAtSlot('adversary', adversaryId)?.sprite
      ?? this.renderer.findBoardCard('adversary', slotIndex);
    if (!located) return false;
    const destination = { x: located.x, y: located.y };
    located.x = source.x;
    located.y = source.y;
    const card = located as unknown as Phaser.GameObjects.Container;
    // A face-down hand means the card is turned over in the hand before it
    // slides; a revealed hand stays face-up throughout (AC3).
    const reveal = this.renderer.adversaryFacesHidden;
    if (reveal) this.renderer.showAdversaryCardBack(card, adversaryId);
    this.animator.placeAdversaryOnBoard({
      target: card,
      destination,
      reveal,
      onReveal: () => this.renderer.showSpiritFace(card, adversaryId),
      onComplete: onLanding,
    });
    return true;
  }

  // ── Draw interaction (free draw, AC2) ────────────────────

  /**
   * Handle a click on the draw deck: move the front card into the hand for
   * free (no Memory, no conversation). An illegal draw (wrong phase, empty
   * deck, hand at the cap) is rejected with container-safe feedback.
   *
   * The front card may be **either kind** — a figure or a moment, because the
   * deck is a composed stream of both (RISE-0MWT53JRE0080EAK). The draw is
   * legal-or-not *before* the kind is consulted: a moment moves into the hand
   * exactly like a figure, so the controller applies the drawn state for both
   * kinds and never re-derives the drawn card from the spirit roster (a moment
   * is not in that roster). The drawn id and display name come from
   * {@link DrawResult}, which resolves a moment's title through
   * `findMomentById`.
   *
   * Every player-facing refusal is reported through the **one** toast choke
   * point ({@link TheRisingAnimator.rejectPlacement}), never a silent
   * `illegalAction`: a swallowed click reads to the player as a dead deck.
   *
   * The `draw` game event is emitted through the shared record-and-emit helper
   * at the **commit point** — immediately after the rules transition and
   * before the deal animation — never from the animation's completion callback
   * (parent AC3). With no transcript recorder attached the event is still
   * emitted, so the dev feed works without transcript recording (parent AC2).
   */
  handleDrawCard(): LegalityResult {
    const state = this.getState();
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    if (this.drawPresentationActive) {
      return illegalAction('The drawn card is still settling.');
    }
    if (this.uiPhase !== 'idle' || state.phase === 'game-over') {
      return illegalAction('A turn is already in progress.');
    }
    // Draw-and-play (RISE-0MX1TETZA009I0AG): once a side has drawn, its turn is
    // a follow-up play or discard, never a second draw. The applied draw state
    // sits in the `draw` phase, so a repeat draw is refused here rather than
    // silently drawing a second card.
    // The turn-draw ruleset (RISE-0MXN5P4SS004IK3H, parent A4) parks the
    // automatic turn-start draw in the same phase, so the same refusal
    // supersedes the manual deck click: no new toast path, one reason.
    if ((getDrawAndPlay() || getTurnDraw()) && state.phase === 'draw') {
      const reason = 'You have already drawn this turn — play a card or discard.';
      this.animator.rejectPlacement(null, reason);
      return illegalAction(reason);
    }
    return this.performDraw({ silentAtBoundaries: false });
  }

  /**
   * Draw the front card of the deck into the hand for free and present it —
   * the one implementation behind both the manual click and
   * {@link autoDrawForTurn}.
   *
   * Assumes the caller has cleared the interaction gates (resolution
   * sequence, draw presentation, UI phase) and that {@link drawCard} decides
   * legality: a refused draw returns the rules' own refusal, toasted unless
   * {@link PerformDrawOptions.silentAtBoundaries} is set.
   *
   * The `draw` game event is emitted through the shared record-and-emit helper
   * at the **commit point** — immediately after the rules transition and
   * before the deal animation — never from the animation's completion callback
   * (parent AC3). With no transcript recorder attached the event is still
   * emitted, so the dev feed works without transcript recording (parent AC2).
   *
   * @param options how the boundary refusals are reported and whether the
   *        drawn turn stays open (see {@link PerformDrawOptions}).
   */
  private performDraw(options: PerformDrawOptions): LegalityResult {
    const state = this.getState();
    const drawn = drawCard(state);
    if (!drawn.result.legal) {
      // A refused draw is explained too: the shared routine renders the toast
      // even with no card to shake (RISE-0MVPXGMQD0001DUI). The automatic
      // turn-start draw stays silent — its boundary is not a refusal
      // (RISE-0MXN5P4SS004IK3H AC2/A3).
      if (!options.silentAtBoundaries) {
        this.animator.rejectPlacement(null, drawn.result.reason);
      }
      return drawn.result;
    }
    const drawnId = drawn.drawnId;
    if (drawnId === null) {
      // A legal draw always names the card that changed hands, so this is
      // unreachable — but a contradiction must still be audible rather than a
      // silent no-op (AC2), so it is refused through the toast, not discarded.
      const reason = 'The draw deck is empty.';
      if (!options.silentAtBoundaries) {
        this.animator.rejectPlacement(null, reason);
      }
      return illegalAction(reason);
    }
    // The drawn card's display name: a spirit's name, or a moment's title.
    const drawnName = drawn.drawnName ?? drawnId;

    // Draw-and-play (RISE-0MX1TETZA009I0AG): park the drawn state in the `draw`
    // phase so the rules know a draw is awaiting a follow-up (a play or a
    // discard), the controller refuses a second draw, and the turn does **not**
    // settle until that follow-up lands. With the flag off the draw keeps the
    // legacy idle phase and settles via `notifyTurnSettled` below.
    //
    // The turn-draw ruleset (RISE-0MXN5P4SS004IK3H AC4) parks the same way, so
    // a turn is draw-then-act-or-pass whatever draw-and-play says.
    const parkDrawnTurn = options.parkDrawnTurn ?? getDrawAndPlay();
    const drawnState = parkDrawnTurn
      ? { ...drawn.state, phase: 'draw' as const }
      : drawn.state;

    const layout = this.renderer.getLayout();
    const source = { x: layout.drawDeck.center.x, y: layout.drawDeck.center.y };

    this.applyState(drawnState);
    // The drawn card's position in the pre-draw deck, when it can be resolved
    // (always the front card, index 0, for the free draw — whatever its kind).
    const deckIndex = state.drawDeck.indexOf(drawnId);
    this.eventLog.draw(
      state.turn,
      drawnId,
      drawnName,
      drawn.cost,
      drawn.state.hand.length,
      deckIndex >= 0 ? deckIndex : undefined,
    );
    // Present the drawn card (face-down flight + in-place reveal of its own
    // face — a figure's or a moment's), then hand the turn to the adversary
    // round. Deferring the settle until the whole draw presentation completes
    // keeps the round from repainting over the in-flight card
    // (RISE-0MVCFRD8I007Z1W3 AC1/AC3).
    this.drawPresentationActive = true;
    this.animateDeal(drawnId, source, () => {
      this.drawPresentationActive = false;
      // A draw can push the drawing side's hand to the cap while the
      // opponent holds the wall, so the end condition (immobility or a
      // completed wall) is re-evaluated after the draw settles.
      const checked = this.applyProgressiveEndCheck(
        drawnState,
        !parkDrawnTurn,
        parkDrawnTurn,
      );
      this.applyState(checked.state);
      if (checked.over) {
        this.finishProgressiveGame(checked.state);
        return;
      }
      if (parkDrawnTurn) {
        // Keep the turn active: the player may now play card(s) or discard, and
        // that follow-up action settles the round (`commitPlay` /
        // `commitDiscard`). A drawn turn is never settled on the draw alone.
        return;
      }
      this.notifyTurnSettled(checked.state, checked.state.phase);
    });
    return legalAction();
  }

  /**
   * The turn's automatic draw: open a player turn already holding the new card
   * (RISE-0MXN5P4SS004IK3H, parent RISE-0MXN027SG002QVJ9 AC2/AC3/A3/A4).
   *
   * The scene calls this at the start of a player turn (after a fresh session's
   * setup and after the adversary's round settles). It is the **same draw** as a
   * manual deck click — the same rules gate, the same deal presentation and the
   * same recorded `draw` event — because it runs the very same
   * {@link performDraw} body.
   *
   * Every guard is a **silent** legal no-op: with no state change and no toast,
   * a boundary here is never a refusal the player caused. That covers the flag
   * being off, an end-of-round resolution playing, a draw presentation still in
   * flight, a non-idle UI phase, a game over, a turn already in progress (any
   * phase other than `idle`) and the two draw boundaries — the hand at
   * `HAND_CAP` or an empty deck, where the turn simply opens normally (A3).
   *
   * Idempotence is keyed on the state's own `turn` number, so a repeated call,
   * a repaint, a resumed checkpoint or two turn-boundary callbacks in one frame
   * can never draw a second card for the same turn (AC3).
   *
   * @returns a legal result on every path — a draw when the turn could open
   *          with a card, and a legal no-op otherwise.
   */
  autoDrawForTurn(): LegalityResult {
    // The ruleset switch: with the flag off the manual deck click stays the
    // player's only draw path (AC5), so nothing happens here.
    if (!getTurnDraw()) return legalAction();

    const state = this.getState();
    if (this.resolutionSequenceActive) return legalAction();
    if (this.drawPresentationActive) return legalAction();
    if (this.uiPhase !== 'idle') return legalAction();
    if (state.phase === 'game-over' || state.phase !== 'idle') return legalAction();
    // One draw per turn: the key is the rules' own turn number, which a draw
    // never advances, so a repeat call in the same turn is inert.
    if (this.autoDrawnTurn === state.turn) return legalAction();
    // The draw boundaries are ordinary states, not refusals: at the cap or with
    // an empty deck the turn opens normally and nothing is toasted (A3).
    if (!canDraw(state.hand, state.drawDeck).legal) return legalAction();

    this.autoDrawnTurn = state.turn;
    return this.performDraw({ silentAtBoundaries: true, parkDrawnTurn: true });
  }

  // ── Hand interaction ────────────────────────────────────

  /**
   * Toggle a hand card in or out of the selection (parent AC5).
   *
   * A click **adds** a card to the pending play, and clicking an already
   * selected card **removes** it again; emptying the selection returns to the
   * idle draw-or-play state and frees the free draw. Selection is a legal
   * no-op over the pure rules state — no hand/VP/board mutation happens on
   * select/deselect cycles — and it is cleared only on a successful play or an
   * explicit cancel (Escape, or toggling the last card off).
   *
   * Every selected card is raised and outlined as one group, the selection
   * count is surfaced, and the slots that accept the **whole** selection
   * highlight, so the affordance always matches the play the rules validate.
   */
  handleHandCardClick(handIndex: number): LegalityResult {
    const state = this.getState();
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    if (state.phase === 'game-over') {
      return illegalAction('The game is over.');
    }
    if (handIndex < 0 || handIndex >= state.hand.length) {
      return illegalAction(`No card at hand slot ${handIndex}.`);
    }
    // Toggle: a card already in the pending selection is removed from it, a new
    // one joins it — a moment toggles in and out exactly like a figure, so
    // several moments (or a mixed clog of moments and spirits) can be selected
    // together and discarded in one action (RISE-0MY63YK7H0082GWW AC1). The
    // single-card moment **play** rule is enforced at the play gate, never by
    // narrowing the selection here. The list stays in hand order so it reads
    // (and drags) in row order regardless of the click sequence.
    const next = this.selection.includes(handIndex)
      ? this.selection.filter((index) => index !== handIndex)
      : [...this.selection, handIndex].sort((left, right) => left - right);
    this.setSelection(next);
    // A card no slot can take is explained immediately, and the slots that
    // accept the whole selection highlight (RISE-0MVN2GP71001C6M5 AC2/AC3). A
    // selection containing a moment is exempt (RISE-0MY63YK7H0082GWW AC4).
    this.explainNoLegalSlotForSelection();
    return legalAction();
  }

  // ── Shared-board play (ordered placement) ────────────────

  /**
   * Play the whole pending selection at a board slot (parent AC5).
   *
   * Ordered placement: the slot must accept **every** card of the selection —
   * one-card plays and multi-card plays go through the same atomic gate
   * (RISE-0MVSRU9I8005A4PU) — so the highlight path and this click path share
   * one legality source. A legal play animates every card, resolves any
   * contest it forms through the cascade, and settles the player action as
   * one step; an illegal one shakes the play's last card, names the offending
   * card in the rules reason and leaves the hand **and** the selection
   * untouched.
   */
  handleBoardSlotClick(slotIndex: number): LegalityResult {
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    if (this.selection.length === 0) {
      return illegalAction('Select a card in hand before playing.');
    }
    const momentId = this.selectedMomentId();
    if (momentId !== null) {
      return this.commitMomentPlayOnSlot(momentId, slotIndex);
    }
    // A selection carrying a moment plus anything else is refused atomically:
    // a moment is its own single-card play and is never silently narrowed
    // (RISE-0MY63YK7H0082GWW AC3).
    if (this.selectionContainsMoment()) {
      return this.rejectMixedMomentPlay();
    }
    const play = this.selectionSpirits();
    if (play.length === 0) {
      return illegalAction('The selected hand card is no longer available.');
    }
    return this.commitPlay(play, slotIndex, this.selectionSources());
  }

  /**
   * Place a dragged hand card at a board slot.
   *
   * The drag is the same play the click flow performs: when the pressed card is
   * part of the pending selection the **whole** selection lands, otherwise the
   * pressed card is the whole play.
   *
   * `dropPoint` is the pointer's release position for a drag: each card's
   * landing flight starts from its own position in the drop-time fan (the
   * pressed card at the drop point, followers at their fan offsets). Omitted on
   * the click/menu paths, which keep the captured resting-hand origin
   * (RISE-0MY6442S0002MTIK).
   */
  handleHandDrop(
    handIndex: number,
    slotIndex: number,
    dropPoint?: RisingDropPoint,
  ): LegalityResult {
    const state = this.getState();
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    const cardId = state.hand[handIndex];
    if (!cardId) {
      return illegalAction(`No card at hand slot ${handIndex}.`);
    }
    const playIndexes = this.playHandIndexes(handIndex);
    const playHasMoment = playIndexes.some((index) => {
      const id = state.hand[index];
      return id !== undefined && isMomentId(id);
    });
    if (playHasMoment) {
      // A moment is never placed as part of a multi-card play: a drag whose
      // play set holds a moment plus anything else is refused atomically, and
      // the selection is never narrowed silently
      // (RISE-0MWR1A414003RSF3 AC4, RISE-0MY63YK7H0082GWW AC3).
      if (playIndexes.length !== 1) {
        return this.rejectMixedMomentPlay();
      }
      // Dragging a lone moment onto a slot is the same play as clicking the
      // slot.
      this.setSelection(playIndexes);
      return this.commitMomentPlayOnSlot(cardId, slotIndex, dropPoint);
    }
    const play = this.spiritsAt(playIndexes);
    if (play.length === 0) {
      return illegalAction(`Unknown spirit "${cardId}".`);
    }
    this.setSelection(playIndexes);
    // A drag release flies each card from the position it was released at (the
    // drop-time fan: the pressed card under the pointer, followers at their
    // fan offsets). A click/menu path has no drop point and keeps the resting
    // hand position, so each gesture's flight starts where the player saw the
    // card (RISE-0MY6442S0002MTIK).
    const sources = dropPoint
      ? this.dropSourcesAt(playIndexes, handIndex, dropPoint)
      : this.sourcesAt(playIndexes);
    return this.commitPlay(play, slotIndex, sources);
  }

  // ── Timeline stack interaction: move or retire (RISE-0MWJNMYZ4002CK5V,
  //    RISE-0MWKLL30H008RCHX) ──

  /**
   * The player board-stack slot currently selected for a move, or `null`.
   *
   * Exposed for the renderer presentation and the interaction tests; the
   * authoritative selection state stays private so it cannot be mutated outside
   * the select/clear seam.
   */
  getSelectedBoardStackSlot(): number | null {
    return this.selectedBoardStack;
  }

  /**
   * The adjacent, completely-empty slots the player stack at `slotIndex` may
   * move into — the one legality source the highlights, the tap path and the
   * drag path all use.
   *
   * Empty when the slot holds no player stack or no neighbour is a legal
   * target; a stack whose only neighbours are occupied simply has no move.
   */
  getBoardStackMoveTargets(slotIndex: number): number[] {
    const state = this.getState();
    const targets: number[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (canMoveStackOnTimeline(state, slotIndex, slot)) targets.push(slot);
    }
    return targets;
  }

  /**
   * Handle a **tap/click** on a board slot as a timeline-stack gesture.
   *
   * The click **arms** a stack; like a drop, the position that completes the
   * gesture decides which action it is — a highlighted adjacent empty slot moves
   * the stack, and the discard pile retires it
   * ({@link handleDiscardZoneClick}). All through the per-destination legality
   * seams:
   * - no stack selected and the slot holds the player's stack → select it,
   *   highlight its adjacent empty targets and (while it is uncontested) paint
   *   the retire rings;
   * - a stack is selected and the slot is a valid target → complete the move
   *   (the tap counterpart of a drop);
   * - a stack is selected and the slot is not a valid target → reject with the
   *   rules explanation (re-selecting a different own stack is allowed).
   *
   * A second tap on the selected stack cancels the selection.
   */
  handleBoardStackClick(slotIndex: number): LegalityResult {
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    if (this.selection.length > 0) {
      // A pending hand play owns the board gesture; moving a stack would
      // hijack it, so the two selections stay mutually exclusive
      // (RISE-0MWBX8G3M004PTKD interaction risk).
      return illegalAction('Finish or clear your hand selection before moving a stack.');
    }
    const state = this.getState();
    if (this.selectedBoardStack !== null) {
      if (slotIndex === this.selectedBoardStack) {
        this.clearBoardStackSelection();
        return legalAction();
      }
      const result = this.evaluateStackMove(this.selectedBoardStack, slotIndex);
      if (!result.legal) return result;
      return this.handleBoardStackDrop(this.selectedBoardStack, slotIndex);
    }
    if (stackDepth(state.board, slotIndex, 'player') === 0) {
      return illegalAction('Only your own stack on the timeline can be moved.');
    }
    this.selectBoardStack(slotIndex);
    return legalAction();
  }

  /**
   * Complete a timeline-stack gesture dropped from `sourceSlot` on `target`.
   *
   * **The one legality seam that decides which action a release means**
   * (RISE-0MWKLL30H008RCHX AC4): a **slot** is the `move-timeline-card`
   * gesture — the drag counterpart of a tap on a highlighted target, with the
   * same transition, slide, consumed action and undo step
   * (RISE-0MWJNMYZ4002CK5V) — while the **discard pile** is the retire
   * gesture. The drop-zone acceptance, the drag highlight and the click path
   * all reach this method through the same per-destination seams
   * ({@link getBoardStackMoveTargets}, {@link retireResult}), so no two surfaces
   * can disagree.
   *
   * A release anywhere else names both destinations instead of guessing.
   *
   * `dropOrigin` is the pointer's release position and held member for a drag
   * release, so the dragged card's landing flight starts where the player let
   * go; omitted on the tap/menu paths, which keep the slot-derived origin
   * (RISE-0MY6442S0002MTIK).
   */
  handleBoardStackDrop(
    sourceSlot: number,
    target: RisingDropZoneData | undefined,
    dropOrigin?: StackDropOrigin,
  ): LegalityResult {
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    if (target === 'discard') {
      return this.handleRetireDrop(sourceSlot, dropOrigin);
    }
    if (typeof target !== 'number') {
      return illegalAction(TIMELINE_STACK_DESTINATION_REASON);
    }
    return this.commitStackMove(sourceSlot, target, dropOrigin);
  }

  /** The legality of a stack move, with the rules layer's explanation. */
  private evaluateStackMove(sourceSlot: number, targetSlot: number): LegalityResult {
    return evaluateMoveStackOnTimeline(this.getState(), sourceSlot, targetSlot);
  }

  /**
   * Select the player stack at `slotIndex` for a move and advertise its valid
   * targets.
   *
   * Clears any pending hand selection first: the two gestures are mutually
   * exclusive, so a hand card can never be played while a stack is armed and a
   * stack can never be armed while a hand play is pending
   * (RISE-0MWBX8G3M004PTKD interaction risk).
   */
  private selectBoardStack(slotIndex: number): void {
    this.clearSelection();
    this.selectedBoardStack = slotIndex;
    this.uiPhase = 'idle';
    this.renderer.setBoardStackSelection(slotIndex);
    this.paintTimelineSelection(this.canSelectRetire(slotIndex) ? slotIndex : null);
    this.renderer.setBoardSlotHighlights(this.getBoardStackMoveTargets(slotIndex));
  }

  /**
   * Withdraw the board-stack selection, the retire rings and the target
   * highlights.
   */
  private clearBoardStackSelection(): void {
    this.selectedBoardStack = null;
    this.renderer.setBoardStackSelection(null);
    this.paintTimelineSelection(null);
    if (this.selection.length === 0) {
      this.renderer.clearBoardSlotHighlights();
    }
  }

  /**
   * Validate and commit the `move-timeline-card` transition, then present the
   * slide and settle the turn action.
   *
   * Atomic: an illegal move is refused with the rules reason and mutates
   * nothing; a legal move is **one** undo step (the whole stack, its source and
   * the consumed action), slides every member as a unit and notifies the
   * settled turn once the slide lands (immediately under reduced motion).
   */
  private commitStackMove(
    sourceSlot: number,
    targetSlot: number,
    dropOrigin?: StackDropOrigin,
  ): LegalityResult {
    const before = this.getState();
    const moved = transition(before, {
      type: 'move-timeline-card',
      sourceSlot,
      targetSlot,
    });
    if (!moved.result.legal) {
      this.animator.rejectPlacement(
        null,
        moved.result.reason ?? 'That stack cannot move there.',
      );
      return moved.result;
    }
    this.clearBoardStackSelection();
    this.clearSelection();
    this.uiPhase = 'idle';
    // A move forfeits a pending final chance at the end of the turn
    // (RISE-0MX1TBYQ4005NWI3): run the shared end check only while a chance is
    // pending, so the ordinary move path keeps its existing settle behaviour
    // (no end check) and this stays a narrow addition.
    const checked = moved.state.finalChance !== null
      ? this.applyProgressiveEndCheck(moved.state, true)
      : null;
    const settled = checked?.state ?? moved.state;
    this.undoRedo.execute(
      new MoveTimelineStackCommand(this, before, settled, sourceSlot, targetSlot),
    );
    // The board was repainted at its post-move slots, so the shared collector
    // can derive each member's pre-move position from the slot delta and slide
    // the whole fan as one unit. A drag drop overrides the held member's origin
    // with the pointer's release position so the dragged card does not leap
    // back to its source slot before sliding (RISE-0MY6442S0002MTIK).
    this.slideBoardStackMove(before, settled, () => {
      if (checked?.over) {
        this.finishProgressiveGame(settled);
        return;
      }
      this.notifyTurnSettled(settled, settled.phase);
    }, dropOrigin);
    return legalAction();
  }

  // ── End turn (turn-draw pass) ───────────────────────────

  /**
   * Handle the End turn pass
   * (RISE-0MXN5P6F0006N1CQ, parent RISE-0MXN027SG002QVJ9 AC4/AC5/A6).
   *
   * Under the turn-draw ruleset (`VITE_RISING_TURN_DRAW`, see
   * {@link getTurnDraw}) a player turn opens with the draw already done, so
   * the player always has a way to settle the round without acting. Pressing
   * End turn applies the pure `end-turn` pass, re-evaluates the end condition
   * through the shared progressive end check, and hands the round to the
   * adversary exactly once (`onSpiritTurnSettled`). A settled match finalises
   * through {@link finishProgressiveGame}, never a silent stall (AC1).
   *
   * The pass is **one undo step** ({@link EndTurnCommand}): one undo restores
   * the previous turn number, phase and every card position (AC3). It never
   * draws and never moves a card: the `end-turn` transition changes only
   * `phase` and `turn`, so the hand, the draw deck, both discard piles and the
   * board are untouched (AC4/AC6).
   *
   * Every refusal is reported through the one toast choke point
   * ({@link TheRisingAnimator.rejectPlacement}), never a silent
   * `illegalAction`: while a resolution sequence is playing, while a
   * draw/discard/retire presentation is in flight, while `uiPhase` is not
   * `idle`, at `game-over`, and when the pure transition refuses (AC2). With
   * the flag off no End turn button exists, so a direct call is a silent no-op
   * that never applies the transition and leaves the state untouched.
   */
  handleEndTurn(): LegalityResult {
    if (!getTurnDraw()) {
      // Flag off: the manual-draw ruleset has no End turn action. A direct
      // call must not apply the transition or change state.
      return illegalAction('End turn is not available in this build.');
    }
    if (this.resolutionSequenceActive) {
      return this.rejectEndTurn('The end-of-round resolution is still playing.');
    }
    if (this.drawPresentationActive) {
      return this.rejectEndTurn('The drawn card is still settling.');
    }
    if (this.discardPresentationActive) {
      return this.rejectEndTurn('The discarded card is still settling.');
    }
    if (this.retirePresentationActive) {
      return this.rejectEndTurn('The retired stack is still settling.');
    }
    if (this.uiPhase !== 'idle') {
      return this.rejectEndTurn('A turn is already in progress.');
    }
    const state = this.getState();
    if (state.phase === 'game-over') {
      return this.rejectEndTurn('The game is over.');
    }
    const ended = transition(state, { type: 'end-turn' });
    if (!ended.result.legal) {
      return this.rejectEndTurn(ended.result.reason);
    }
    // Re-evaluate the end condition before the single settled apply, so the
    // one undo step carries the final state (a final-chance grant/clear or a
    // settled match) and the round is never painted twice.
    const checked = this.applyProgressiveEndCheck(ended.state);
    const command = new EndTurnCommand(this, state, ended.state);
    command.foldSettle(checked.state);
    this.undoRedo.execute(command);
    if (checked.over) {
      this.finishProgressiveGame(checked.state);
      return legalAction();
    }
    this.notifyTurnSettled(checked.state, checked.state.phase);
    return legalAction();
  }

  /** Refuse the End turn pass through the one toast choke point (AC2). */
  private rejectEndTurn(reason: string): LegalityResult {
    this.animator.rejectPlacement(null, reason);
    return illegalAction(reason);
  }

  // ── Discard / retire interaction (RISE-0MVLJDY46000S9I7, AC3) ──────

  /**
   * Handle a click on the player's discard zone: retire the selected timeline
   * stack, or discard the **whole pending hand selection** to the face-up
   * discard pile (the escape hatch when ordered placement leaves no legal
   * slot).
   *
   * One timeline selection and the hand selection are mutually exclusive, so a
   * click always names exactly one group: a selected timeline stack is retired
   * through {@link commitRetire}, otherwise the hand batch is discarded through
   * {@link commitDiscard}. Each path is one action, one undo step and one
   * settle. With nothing selected the click is rejected with today's copy.
   *
   * A batch any of whose cards cannot be discarded (wrong phase, card no
   * longer in hand) is refused **atomically** (AC5): nothing leaves the hand,
   * the pile is unchanged and the selection survives so the player can adjust
   * it — the rules reason is surfaced as today. A retire that is illegal for
   * any reason leaves the board and pile unchanged and keeps the selection.
   */
  handleDiscardZoneClick(): LegalityResult {
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    if (this.selectedBoardStack !== null) {
      return this.commitRetire(this.selectedBoardStack);
    }
    if (this.selection.length === 0) {
      return illegalAction('Select a card in hand before discarding.');
    }
    const cards = this.selectionDiscardables();
    // A selected card that no longer resolves refuses the **whole** batch
    // (AC5): `discardablesAt` skips anything no longer in the hand, so a
    // resolved set smaller than the selection means a selected card has gone —
    // nothing is discarded and the selection survives.
    if (cards.length !== this.selection.length) {
      return illegalAction('The selected hand card is no longer available.');
    }
    return this.commitDiscard(cards);
  }

  /**
   * Retire a timeline stack dragged onto the discard zone
   * (RISE-0MWKLL30H008RCHX).
   *
   * The drop mirrors {@link handleDiscardDrop}: the zone accepted the drop from
   * the same retire legality seam the click path and the pickup veto use, and
   * the whole stack leaves as one action. The slot is the one the drag carried;
   * the transition re-derives the stack from the board, so the gesture can never
   * disagree with the rules about what was retired.
   */
  handleRetireDrop(slotIndex: number, dropOrigin?: StackDropOrigin): LegalityResult {
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    return this.commitRetire(slotIndex, dropOrigin);
  }

  /**
   * Discard a hand card dragged onto the discard zone.
   *
   * The gesture carries the selection exactly like a play drag
   * ({@link handleHandDrop}): when the pressed card belongs to the pending
   * selection the **whole** selection is discarded, otherwise just the pressed
   * card — the same rule the click path applies ({@link handleDiscardZoneClick}),
   * resolved through the same legality seam, so the drop highlight and the
   * click rejection reason can never disagree for a batch
   * (RISE-0MW3UHNTF00958JQ AC1/AC4).
   *
   * `dropPoint` is the pointer's release position for a drag release: each
   * card's flight starts at its own position in the drop-time fan. Omitted on
   * the click/menu paths, which keep the captured resting-hand origin
   * (RISE-0MY6442S0002MTIK).
   */
  handleDiscardDrop(handIndex: number, dropPoint?: RisingDropPoint): LegalityResult {
    const state = this.getState();
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    const cardId = state.hand[handIndex];
    if (!cardId) {
      return illegalAction(`No card at hand slot ${handIndex}.`);
    }
    const discardIndexes = this.playHandIndexes(handIndex);
    const cards = this.discardablesAt(discardIndexes);
    if (cards.length === 0) {
      return illegalAction(`Unknown card "${cardId}".`);
    }
    // A selected card that no longer resolves refuses the **whole** batch
    // (AC5): `discardablesAt` skips anything no longer in the hand, so a
    // resolved set smaller than the carried indexes means a selected card has
    // gone — nothing is discarded and the selection survives.
    if (cards.length !== discardIndexes.length) {
      return illegalAction('The selected hand card is no longer available.');
    }
    // A drag release flies each card from the drop-time fan (the pressed card
    // under the pointer, followers at their fan offsets); a click/menu path
    // keeps its captured hand position (RISE-0MY6442S0002MTIK).
    const dropSources = dropPoint
      ? this.dropSourcesAt(discardIndexes, handIndex, dropPoint)
      : undefined;
    return this.commitDiscard(cards, dropSources);
  }

  /**
   * Validate and commit a discard **batch** — one card, or the whole pending
   * selection — then present its flights and settle the player action when the
   * last card lands.
   *
   * The batch is a list of **cards**, not spirits: a moment is a card in the
   * hand like any figure, and the escape hatch exists precisely to unstick a
   * hand, so a moment is discarded exactly as a figure is — same transition,
   * same atomic refusal, same one undo step, same flight and settle, with the
   * moment face painted by its own ghost (RISE-0MWSJOXOJ004S00L AC1/AC4).
   *
   * The commit is unchanged in everything but cardinality (parent
   * RISE-0MW18M9NJ0094BUY AC1–AC5, RISE-0MW3UHO4M004BMET AC1–AC4): **one**
   * `discard-spirit` transition applies the whole carried set atomically (AC5
   * — a batch any of whose cards is refused is refused wholly, the input state
   * returns untouched), the transcript entry and the **single** undo step
   * ({@link DiscardSpiritCommand}, AC3) all happen at the commit point, so an
   * illegal discard, the transcript and autosave behave exactly as before.
   *
   * What the animation changes is the settle: every card's hand position is
   * captured **before** the repaint, the batch discard is applied (the hand
   * row rebuilds and the pile's count advances by the batch size), and the
   * cards then fly to the pile centre behind a presentation-active guard. The
   * post-discard end-check and the `end-turn` settle are deferred to the
   * **last** flight's landing (AC2 — one settle, one adversary offer, never
   * one per card; the draw's `drawPresentationActive` pattern,
   * RISE-0MVCFRD8I007Z1W3 AC1), so the adversary round can never repaint over
   * the in-flight cards, and the settled state is folded into the same undo
   * step when it is applied.
   */
  private commitDiscard(
    cards: readonly (Spirit | MomentCard)[],
    dropSources?: ReadonlyMap<string, { x: number; y: number }>,
  ): LegalityResult {
    if (this.discardPresentationActive) {
      return illegalAction('The discarded card is still settling.');
    }
    const state = this.getState();
    const cardIds = cards.map((card) => card.id);
    const discarded = transition(state, { type: 'discard-spirit', spiritIds: cardIds });
    if (!discarded.result.legal) {
      this.rejectSpirit(cards[cards.length - 1]!.id, discarded.result.reason);
      return discarded.result;
    }

    // Capture every flight's start **before** the repaint destroys the hand
    // row (AC1): each card's hand slot, never its destination. A drag drop
    // supplies the drop-time fan positions instead, so the flight starts
    // where the player released the card (RISE-0MY6442S0002MTIK).
    const sources = new Map<string, { x: number; y: number }>();
    for (const card of cards) {
      sources.set(
        card.id,
        dropSources?.get(card.id)
          ?? this.captureHandSource(card.id, state.hand.indexOf(card.id)),
      );
    }

    this.clearSelection();
    // One record-and-emit call **per card**, at the commit point (parent AC3,
    // RISE-0MW3UHO4M004BMET AC4): each `discard` record carries the hand size
    // **after the whole batch** — the transition applies the batch at once, so
    // the post-batch hand size is the one `discarded.state.hand.length` for
    // every record of the batch. A moment records its **title** (a moment has
    // no figure name), so the transcript reads as a moment rather than as a
    // blank id.
    for (const card of cards) {
      this.eventLog.discard(
        state.turn,
        'player',
        card.id,
        discardableCardName(card),
        discarded.state.hand.length,
      );
    }

    // The state change repaints the pile instantly; hold its pre-discard top so
    // the cards read as off the pile until they land (AC2/AC5).
    this.renderer.holdDiscardPile('player');
    // One undo step at the commit point: the batch discard is applied now, the
    // settle is folded into this same step when the flights land. The commit
    // application is transient (the round has not settled yet), so its settle
    // notification is deferred to the landing, keeping one autosave/one
    // `state-settled` per batch.
    const command = new DiscardSpiritCommand(this, state, discarded.state, cardIds);
    this.deferSettleNotification = true;
    try {
      this.undoRedo.execute(command);
    } finally {
      this.deferSettleNotification = false;
    }

    this.discardPresentationActive = true;
    // Fly every card of the batch; settle once when the **last** one lands.
    let pending = cards.length;
    const settle = (): void => {
      pending -= 1;
      if (pending > 0) return;
      this.renderer.releaseDiscardPile('player');
      this.discardPresentationActive = false;
      // A discard cannot resolve a contest, so the action simply settles and
      // the end condition is re-evaluated — now that every card has landed.
      const checked = this.applyProgressiveEndCheck(discarded.state);
      command.foldSettle(checked.state);
      this.applyState(checked.state);
      if (checked.over) {
        this.finishProgressiveGame(checked.state);
        return;
      }
      this.notifyTurnSettled(checked.state, checked.state.phase);
    };
    for (const card of cards) {
      this.animateDiscard(card, sources.get(card.id) ?? { x: 0, y: 0 }, settle);
    }
    return legalAction();
  }

  /**
   * Capture where a discarded card (or a played moment) sits **before** the
   * repaint, so its flight starts where the player saw it
   * (RISE-0MW3MGTLS004TFFE AC1).
   *
   * The hand row's own layout anchors are the source of truth: a selected card
   * is drawn raised out of the row ({@link HAND_SELECTION_LIFT}) and a dragged
   * one follows the pointer, so the live sprite's position describes the
   * *gesture*, not the card's hand slot. The resting hand position is where the
   * card came from, and it is never the destination, so the flight always reads
   * as the card leaving the hand. When the index cannot be resolved (a hand
   * repainted under a shorter row) the live sprite stands in, and the hand
   * row's centre is the last resort.
   *
   * Shared by the discard flight and the named moment flight
   * (RISE-0MY6NIPGX0072ZSP): either card kind is captured the same way —
   * the resting hand position before the repaint removes it from the hand.
   */
  private captureHandSource(
    spiritId: string,
    handIndex: number,
  ): { x: number; y: number } {
    const base = handIndex >= 0 ? this.renderer.handView.getBasePosition(handIndex) : undefined;
    if (base) return { x: base.x, y: base.y };
    const sprite = this.renderer.findSpiritSprite('hand', spiritId);
    if (sprite) return { x: sprite.x, y: sprite.y };
    const layout = this.renderer.getLayout();
    return { x: layout.hand.center.x, y: layout.hand.center.y };
  }

  /**
   * Fly a discarded card from its captured hand position to the player's
   * discard pile centre, face-up, then run `onLanding`
   * (RISE-0MW3MGTLS004TFFE AC2/AC3).
   *
   * The flight animates a disposable copy of the card: the discard's repaint
   * destroys the hand sprite, so the copy is what travels, and it is destroyed
   * on landing (the pile paints the settled top card). The landing is the
   * animator's own `landing` promise, so no caller re-derives the beat from a
   * millisecond window; a presentation transport that returns no landing handle
   * (an animator stub in a test, or an older animator) instead settles on the
   * exported flight window, so the turn can never hang and a repaint can never
   * strand the pile hold.
   */
  private animateDiscard(
    card: Spirit | MomentCard,
    source: { x: number; y: number },
    onLanding: () => void,
  ): void {
    const layout = this.renderer.getLayout();
    const destination = { x: layout.discard.center.x, y: layout.discard.center.y };
    // A moment flies as its own face — the card the player saw leaving the
    // hand, never a figure face (RISE-0MWSJOXOJ004S00L AC1).
    const target =
      'title' in card
        ? this.renderer.createMomentDiscardFlightGhost(card, source)
        : this.renderer.createDiscardFlightGhost(card, source);
    if (!target) {
      // No display object to fly (a headless renderer): settle on the commit
      // tick, exactly like the pre-animation discard.
      onLanding();
      return;
    }
    const flight = this.animator.discardToPile({
      target: target as unknown as RisingCardTarget,
      source,
      destination,
      depth: RISING_DISCARD_FLIGHT_DEPTH,
      destroyAfter: true,
    });
    const landing = flight?.landing;
    if (landing && typeof landing.then === 'function') {
      void landing.then(onLanding, onLanding);
      return;
    }
    this.scene.time.delayedCall(RISING_DISCARD_FLIGHT_DURATION, onLanding);
  }

  /**
   * Record a no-battle moment sweep in the transcript and live feed
   * (RISE-0MX0J5U5Y001ZI8G AC2).
   *
   * Call at the commit point alongside the enemy placement that swept the
   * moment, so the removal is presented rather than an invisible loss.
   */
  private recordMomentSweep(sweep: MomentSweepInfo, turn: number): void {
    const moment = findMomentById(sweep.momentId);
    this.eventLog.momentSwept(
      turn,
      sweep.side,
      sweep.momentId,
      moment?.title ?? sweep.momentId,
      sweep.slotIndex,
    );
  }

  /**
   * Present a swept moment leaving its slot face-up for its owner's discard
   * pile (RISE-0MX0J5U5Y001ZI8G AC2). Presentation only: the state already
   * moved the moment. A missing renderer/animator surface degrades to the
   * settled repaint, and the held discard pile is always released.
   */
  private presentMomentSweep(sweep: MomentSweepInfo): void {
    const release = (): void => {
      this.renderer.releaseDiscardPile?.(sweep.side);
    };
    const moment = findMomentById(sweep.momentId);
    const slotCentre = this.renderer.boardSlots()[sweep.slotIndex];
    if (!moment || !slotCentre) {
      release();
      return;
    }
    const layout = this.renderer.getLayout();
    const destination =
      sweep.side === 'player'
        ? { x: layout.discard.center.x, y: layout.discard.center.y }
        : { x: layout.adversaryDiscard.center.x, y: layout.adversaryDiscard.center.y };
    const source = { x: slotCentre.x, y: slotCentre.y };
    const target = this.renderer.createMomentDiscardFlightGhost(moment, source);
    if (!target) {
      release();
      return;
    }
    const flight = this.animator.sweepMomentFromSlot({
      target: target as unknown as RisingCardTarget,
      source,
      destination,
      depth: RISING_DISCARD_FLIGHT_DEPTH,
      destroyAfter: true,
    });
    const landing = flight?.landing;
    if (landing && typeof landing.then === 'function') {
      void landing.then(release, release);
      return;
    }
    // A presentation stub with no landing handle settles on the exported
    // flight window, so the held pile can never be stranded.
    this.scene.time.delayedCall(
      this.animator.reducedMotion ? 50 : RISING_DISCARD_FLIGHT_DURATION,
      release,
    );
  }

  /**
   * Present an adversary's discarded card: fly it from its captured hand
   * position to the adversary discard pile centre, reveal its face on landing
   * and then run `onLanding` (RISE-0MW3MIO0F003BLPL AC2/AC3).
   *
   * Mirrors {@link animateDiscard} for the hand the player cannot see. The
   * adversary's hand is face-down by default, so the flight shows the
   * adversary deck back and the face is swapped in at the landing flip's
   * midpoint — the existing `card-back-overlay` + reveal idiom
   * ({@link TheRisingRenderer.showSpiritFace}), the same beat the placement and
   * the draw use. The hand's mode is read **now**, so the dev-only "Reveal AI
   * Cards" toggle is honoured: a revealed hand flies face-up with no forced
   * back and no flip.
   *
   * The flight animates an untracked ghost (the discard's repaint destroys the
   * hand sprite) and destroys it on landing, so no ghost outlives its flight.
   * The landing is the animator's own `landing` promise, never a re-derived
   * millisecond window; a presentation transport that returns no landing handle
   * (an animator stub in a test) settles on the exported flight window —
   * including the reveal flip, so the round can never hang and the pile's hold
   * can never be stranded.
   */
  private animateAdversaryDiscard(
    adversary: Adversary,
    source: { x: number; y: number },
    onLanding: () => void,
  ): void {
    const layout = this.renderer.getLayout();
    const destination = {
      x: layout.adversaryDiscard.center.x,
      y: layout.adversaryDiscard.center.y,
    };
    // A face-down hand shows the deck back and reveals on landing; a revealed
    // hand is never forced back to a card back (AC3).
    const reveal = this.renderer.adversaryFacesHidden;
    const target = this.renderer.createAdversaryDiscardFlightGhost(
      adversary,
      source,
      reveal,
    );
    if (!target) {
      // No display object to fly (a headless renderer): settle on the commit
      // tick, exactly like the pre-animation discard.
      onLanding();
      return;
    }
    let settled = false;
    const settle = (): void => {
      if (settled) return;
      settled = true;
      target.destroy();
      onLanding();
    };
    const flight = this.animator.discardToPile({
      target: target as unknown as RisingCardTarget,
      source,
      destination,
      depth: RISING_DISCARD_FLIGHT_DEPTH,
      // The landing reveal needs the ghost alive: it is destroyed here, once
      // the flight (and any flip) has landed, never by the shared helper.
      destroyAfter: false,
      reveal,
      onReveal: () => this.renderer.showSpiritFace(target, adversary.id),
    });
    const landing = flight?.landing;
    if (landing && typeof landing.then === 'function') {
      void landing.then(settle, settle);
      return;
    }
    this.scene.time.delayedCall(
      reveal ? RISING_DISCARD_REVEAL_MS : RISING_DISCARD_FLIGHT_DURATION,
      settle,
    );
  }

  /**
   * Capture the retired stack's board sprites before the settled repaint
   * removes them (RISE-0MWKLL48T000UUOO).
   *
   * A retire moves the **whole** stack, so every member gets its own flight.
   * The card's own painted sprite is detached by id (the same idiom the
   * `instantFaceOff` disposal flights use); a member already absent from the
   * renderer falls back to a disposable ghost at its slot cell, and a card with
   * no loaded content is skipped — the settled repaint then carries it, exactly
   * like the discard branch's degraded path.
   */
  private captureRetiredAdversaryCards(
    cardIds: readonly string[],
    slotIndex: number | null,
  ): readonly RetiredCardFlight[] {
    const flights: RetiredCardFlight[] = [];
    const slots = this.renderer.boardSlots();
    const cell = slotIndex !== null ? slots[slotIndex] : undefined;
    const fallback = cell
      ? { x: cell.x, y: cell.y - RISING_BOARD_CARD_OFFSET }
      : undefined;
    for (const cardId of cardIds) {
      const detached = this.renderer.detachBoardCardById('adversary', cardId);
      if (detached) {
        flights.push({
          cardId,
          target: detached as unknown as RisingCardTarget,
          source: { x: detached.x, y: detached.y },
        });
        continue;
      }
      if (!fallback) continue;
      const ghost = this.renderer.createDisposalFlightGhost('adversary', cardId, fallback);
      if (ghost) {
        flights.push({
          cardId,
          target: ghost as unknown as RisingCardTarget,
          source: fallback,
        });
      }
    }
    return flights;
  }

  /**
   * Fly every retired card to the adversary discard pile and run `onLanding`
   * once, after the **last** card has arrived (RISE-0MWKLL48T000UUOO AC4).
   *
   * Reuses the animator's shared `discardToPile` beat (one motion, one sound,
   * one idiom with the direct discard) and destroys each flight's sprite on
   * landing. A transport that returns no landing handle (an animator stub)
   * settles on the exported flight window instead, so the round can never hang
   * and the held pile can never be stranded.
   */
  private animateAdversaryRetire(
    flights: readonly RetiredCardFlight[],
    onLanding: () => void,
  ): void {
    if (flights.length === 0) {
      onLanding();
      return;
    }
    const layout = this.renderer.getLayout();
    const destination = {
      x: layout.adversaryDiscard.center.x,
      y: layout.adversaryDiscard.center.y,
    };
    let remaining = flights.length;
    let settled = false;
    const settleOne = (): void => {
      if (settled) return;
      remaining -= 1;
      if (remaining > 0) return;
      settled = true;
      onLanding();
    };
    for (const flight of flights) {
      const handle = this.animator.discardToPile({
        target: flight.target,
        source: flight.source,
        destination,
        depth: RISING_DISCARD_FLIGHT_DEPTH,
        destroyAfter: true,
      });
      const landing = handle?.landing;
      if (landing && typeof landing.then === 'function') {
        void landing.then(settleOne, settleOne);
      } else {
        this.scene.time.delayedCall(RISING_DISCARD_FLIGHT_DURATION, settleOne);
      }
    }
  }

  /**
   * The legality of retiring the player's stack at `slotIndex`, through the one
   * shared eligibility seam (RISE-0MWKLL1DN003563D's `retireRejection`, reached
   * via the `retire-spirit` transition).
   *
   * Every retire decision — the click rejection, the drop-zone `canAccept`, its
   * `illegalReason` and the pickup veto — routes through this method, so the
   * surfaces can never disagree about whether a stack may be retired
   * (RISE-0MWKLL30H008RCHX AC4). The gate also refuses a retire while the
   * end-of-round resolution plays or a retired stack is still in flight.
   */
  private retireResult(slotIndex: number): LegalityResult {
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    if (this.retirePresentationActive) {
      return illegalAction('The retired cards are still settling.');
    }
    return transition(this.getState(), { type: 'retire-spirit', slotIndex }).result;
  }

  /** Whether the selected stack may be retired (the drop-zone acceptance). */
  private canAcceptRetireDrop(slotIndex: number): boolean {
    return this.retireResult(slotIndex).legal;
  }

  /** The player-facing reason a retire drop was refused, or `undefined`. */
  private retireRejectionReason(slotIndex: number): string | undefined {
    const result = this.retireResult(slotIndex);
    return result.legal ? undefined : result.reason;
  }

  /**
   * Whether a card-face click on `slotIndex` should select the stack for
   * retiring rather than fall through to the historical slot click.
   *
   * Only an **uncontested** player stack in a phase that can retire qualifies;
   * every other card face — a contested slot, the wrong phase — keeps today's
   * play/contest meaning (RISE-0MWKLL30H008RCHX AC1/AC4).
   */
  private canSelectRetire(slotIndex: number): boolean {
    return this.retireResult(slotIndex).legal;
  }

  /**
   * Capture where a timeline card sits **before** the retire repaint, so its
   * flight starts where the player saw it.
   *
   * The board sprite is resolved by card id (the live model), with the slot
   * cell as the fallback so an unavailable sprite still starts the flight at
   * the timeline rather than at the pile.
   */
  private captureRetireSource(
    slotIndex: number,
    cardId: string,
  ): { x: number; y: number } {
    const located = typeof this.renderer.findBoardCardAtSlot === 'function'
      ? this.renderer.findBoardCardAtSlot('player', cardId)
      : undefined;
    if (located) return { x: located.sprite.x, y: located.sprite.y };
    const top = this.renderer.findBoardCard('player', slotIndex);
    if (top) return { x: top.x, y: top.y };
    const slot = this.renderer.boardSlots()[slotIndex];
    return slot ? { x: slot.x, y: slot.y + RISING_BOARD_CARD_OFFSET } : { x: 0, y: 0 };
  }

  /**
   * Validate and commit a **retire** — the whole player stack at `slotIndex` —
   * then present its flights and settle the player action when the last card
   * lands (RISE-0MWKLL30H008RCHX).
   *
   * This is the `commitDiscard` cadence with {@link retirePresentationActive}
   * replacing {@link discardPresentationActive}: one `retire-spirit` transition
   * applies the whole stack atomically (plan decision PD2 — the transition
   * derives the stack from the board, so click and drag can never disagree),
   * one `RetireSpiritCommand` records the whole retire as **one** undo step
   * (AC5), and the `retire` transcript records one event per card in stack
   * order at the commit point.
   *
   * Illegal for any reason — wrong phase, contested slot, a card no longer on
   * the board, an empty selection, an in-flight presentation — retires
   * **nothing**: the board and pile are untouched, the rules reason surfaces
   * through the existing rejection seam and the selection survives so the
   * player can adjust it (AC2).
   *
   * A legal retire captures each card's board position **before** the repaint,
   * holds the pile, applies the retire, then flies every card to the pile
   * centre behind the presentation gate. The end-check and the `end-turn`
   * settle are deferred to the **last** landing (AC3 — one settle, one adversary
   * offer, one autosave), and the settled state is folded into the same undo
   * step.
   */
  private commitRetire(slotIndex: number, dropOrigin?: StackDropOrigin): LegalityResult {
    const state = this.getState();
    const result = this.retireResult(slotIndex);
    if (!result.legal) {
      const members = stackMembers(state.board, slotIndex, 'player');
      this.rejectSpirit(members[members.length - 1]?.spiritId, result.reason);
      return result;
    }

    const retired = transition(state, { type: 'retire-spirit', slotIndex });
    const cardIds = stackMembers(state.board, slotIndex, 'player').map(
      (member) => member.spiritId,
    );

    // Capture every flight's start **before** the repaint destroys the board
    // sprites: each card's own board position, never the pile. A drag drop's
    // held member starts at the pointer's release position instead
    // (RISE-0MY6442S0002MTIK).
    const sources = new Map<string, { x: number; y: number }>();
    for (const cardId of cardIds) {
      const dropped = dropOrigin?.cardId === cardId ? dropOrigin.point : undefined;
      sources.set(cardId, dropped ?? this.captureRetireSource(slotIndex, cardId));
    }

    // The selection has named exactly one stack; it is consumed by the commit
    // (an illegal retire returns above and keeps it).
    this.clearBoardStackSelection();
    // One record-and-emit call **per card**, at the commit point, in stack
    // order (bottom → top), so the feed names each retired card and the slot it
    // left (parent AC5).
    for (const cardId of cardIds) {
      this.eventLog.retire(
        state.turn,
        'player',
        cardId,
        this.rosterById.get(cardId)?.name ?? cardId,
        slotIndex,
      );
    }

    // Hold the pile's pre-retire top and count until the cards land (the
    // discard's idiom), so the pile reads as receiving the stack rather than
    // showing it before the flight.
    this.renderer.holdDiscardPile('player');
    const command = new RetireSpiritCommand(
      this,
      state,
      retired.state,
      cardIds,
      slotIndex,
    );
    // The commit application is transient (the round has not settled yet), so
    // its settle notification is deferred to the landing — one autosave/one
    // `state-settled` per retire.
    this.deferSettleNotification = true;
    try {
      this.undoRedo.execute(command);
    } finally {
      this.deferSettleNotification = false;
    }

    this.retirePresentationActive = true;
    let pending = cardIds.length;
    const settle = (): void => {
      pending -= 1;
      if (pending > 0) return;
      this.renderer.releaseDiscardPile('player');
      this.retirePresentationActive = false;
      // A retire cannot resolve a contest, so the action simply settles and the
      // end condition is re-evaluated — now that every card has landed.
      const checked = this.applyProgressiveEndCheck(retired.state);
      command.foldSettle(checked.state);
      this.applyState(checked.state);
      if (checked.over) {
        this.finishProgressiveGame(checked.state);
        return;
      }
      this.notifyTurnSettled(checked.state, checked.state.phase);
    };
    for (const cardId of cardIds) {
      const spirit = this.rosterById.get(cardId);
      if (!spirit) {
        // Unknown content: settle this card's beat immediately rather than
        // hold the gate for a flight that can never present the card.
        settle();
        continue;
      }
      this.animateDiscard(spirit, sources.get(cardId) ?? { x: 0, y: 0 }, settle);
    }
    return legalAction();

  }

  /**
   * Validate and commit a **play** — one card, or the whole pending selection —
   * then settle the player action.
   *
   * The play is validated atomically through the shared gate
   * (RISE-0MVSRUDCV0061WH0): if any card is refused, nothing is placed, the
   * hand is unchanged and the selection survives so the player can adjust it.
   * A legal play lays every card in one transition as the turn's single
   * action, resolves any contest through the cascade, and is recorded as
   * **one** reversible command, so a single undo restores the previous stack
   * and the whole hand.
   *
   * A contested slot resolves inside the transition itself, presented through
   * the one shared contested-placement sequencer
   * ({@link presentContestedPlacement}) so its beats are the adversary's. The
   * player's contested placement follows the same **interim paint → hand →
   * slot flight → `RISING_CASCADE_HOLD` → settled repaint → face-off cascade**
   * order (RISE-0MWMCVM1E005MS54): every card of the batch flies from its
   * captured hand position, the settled `cascade.next` is folded into the same
   * one undo step and applied only at the landing plus hold, and the cascade
   * never starts over a card still in the air. The adversary round is then
   * offered through {@link onSpiritTurnSettled}.
   *
   * @param play    The cards laid together, in hand order.
   * @param slotIndex The single slot every card lands in.
   * @param sources Each card's flight origin, keyed by card id: the drop-time
   *        fan position for a drag release, the captured resting hand position
   *        otherwise.
   */
  private commitPlay(
    play: readonly Spirit[],
    slotIndex: number,
    sources: ReadonlyMap<string, { x: number; y: number }>,
  ): LegalityResult {
    const state = this.getState();
    const played = applyPlay(state, play, slotIndex);
    if (!played.result.legal) {
      // One record-and-emit call at the rejection commit point: the live feed
      // carries the verbatim rules `reason`, before any rejection feedback
      // plays (parent AC3). The play's last card is shaken (the selection
      // keeps the whole hand on screen); a rejection is atomic, and the
      // selection stays so the player can fix the play.
      const affected = play[play.length - 1]!;
      this.eventLog.placementAttempted(
        state.turn, 'player', affected.id, slotIndex, false, played.result.reason,
        undefined, { cards: orderSpiritPlay(play.map((spirit) => spirit.id)) },
      );
      // The explanation is shown through the single rejection-feedback choke
      // point, so the toast text is the rules-layer `reason` verbatim and
      // names the offending card.
      this.rejectSpirit(affected.id, played.result.reason);
      return played.result;
    }

    // A prospective contest on a player-initiated placement opens the
    // confirmation gate *before* any state, transcript, undo or presentation
    // work: the provisional play is read for both sides' rules-sourced support
    // and the gate awaits the player's choice (RISE-0MXUB0TD90093OOV).
    if (
      this.onFaceOffConfirmation
      && this.isProspectiveContest(played, slotIndex)
    ) {
      return this.openFaceOffConfirmation(state, played, play, slotIndex, sources);
    }

    return this.commitLegalPlay(state, played, play, slotIndex, sources);
  }

  /**
   * Whether the provisional play forms a contested slot: both sides occupy the
   * target slot after the legal placement.
   */
  private isProspectiveContest(played: PlayResult, slotIndex: number): boolean {
    const slot = played.state.board[slotIndex];
    if (!slot) return false;
    return slot.player.length > 0 && slot.adversary.length > 0;
  }

  /**
   * Open the player-initiated face-off confirmation gate: stage both sides'
   * supporting cards at the contested slot (presentation only), ask for the
   * choice, and either continue through the existing commit path (Yes) or
   * return the staged cards and leave every rules/transcript/undo surface
   * untouched (No).
   *
   * Input stays gated from the moment the dialog opens: the shared
   * resolution gate is held across the pending choice, then handed to the
   * existing presented sequence on Yes or released after the return on No.
   */
  private openFaceOffConfirmation(
    state: RisingState,
    played: PlayResult,
    play: readonly Spirit[],
    slotIndex: number,
    sources: ReadonlyMap<string, { x: number; y: number }>,
  ): LegalityResult {
    this.resolutionSequenceActive = true;
    this.clearSelection();
    // Drop the selected card's raised hover-lift back to its resting hand
    // position now: on `No` there is no repaint, so the hand row must already
    // match its pre-drop geometry (RISE-0MXUB0TD90093OOV AC3).
    this.renderer.setHandSelection([], HAND_SELECTION_LIFT);
    this.uiPhase = 'idle';

    const board = stateBoardToLoopBoard(played.state);
    const request: FaceOffConfirmationRequest = {
      slotIndex,
      playedCardIds: play.map((spirit) => spirit.id),
      playerSupport: evaluateSupportBonus(board, 'player', slotIndex),
      adversarySupport: evaluateSupportBonus(board, 'adversary', slotIndex),
    };

    const staging = this.buildSupportPreviewMoves(played.state, request, slotIndex);

    const releaseOnNo = (): void => {
      this.renderer.setHandSelection([], HAND_SELECTION_LIFT);
      this.releaseResolutionGate();
    };
    const returnStaged = (): void => {
      // Nothing to animate home when no support was staged: release at once so
      // an empty return timeline can never hang the gate (AC1).
      if (staging.length === 0) {
        releaseOnNo();
        return;
      }
      this.animator.returnSupportPreview(
        staging.map((move) => ({
          target: move.target,
          from: move.to,
          to: move.from,
          ...(move.toRotation === undefined ? {} : { fromRotation: move.toRotation }),
          ...(move.fromRotation === undefined ? {} : { toRotation: move.fromRotation }),
          ...(move.toDepth === undefined ? {} : { fromDepth: move.toDepth }),
          ...(move.fromDepth === undefined ? {} : { toDepth: move.fromDepth }),
        })),
        releaseOnNo,
      );
    };
    const accepted = (ok: boolean): void => {
      if (ok) {
        // The staged preview's sprites are about to be repainted away by
        // the existing sequence, so stop their tweens first.
        this.animator.cancelSupportPreview(staging);
        this.commitLegalPlay(state, played, play, slotIndex, sources);
        return;
      }
      returnStaged();
    };
    // Stage first, then ask: the dialog opens only once the supporting cards
    // have settled at the contested slot, so the player sees the whole
    // commitment before answering (RISE-0MY6R2TXW000ALCD AC4). Under reduced
    // motion (or with no supporting cards) the slide completes synchronously,
    // so the question still opens on this tick.
    const askForChoice = (): void => {
      let choice: Promise<boolean> | boolean;
      try {
        choice = this.onFaceOffConfirmation!(request);
      } catch {
        // A hook that throws synchronously is a failed confirmation: return
        // the staged cards and release the gate, exactly as a rejected promise
        // does.
        returnStaged();
        return;
      }
      void Promise.resolve(choice).then(accepted, returnStaged);
    };
    this.animator.stageSupportPreview(staging, askForChoice);
    return legalAction();
  }

  /**
   * Build the staged-preview moves for every member of both sides'
   * contributing support stacks, from its own slot to the contested slot.
   * Rules-sourced: the stacks are exactly the request's
   * {@link SupportBonus.helpers}, expanded to every member bottom → top.
   *
   * Each side fans its own supporting cards around the contested slot centre
   * through the shared stack-fan geometry ({@link stackFanSpreads}, budgeted by
   * {@link supportPreviewFanBudget} against the viewport edge) so every
   * participating card reads as its own card — a visible sliver with its
   * strength badge and the fan's tilt — instead of stacking behind its
   * neighbours. The staged cards are raised above the board in fan order
   * (`toDepth`) and their resting rotation and depth are captured so the `No`
   * return restores the exact home pose.
   */
  private buildSupportPreviewMoves(
    state: RisingState,
    request: FaceOffConfirmationRequest,
    slotIndex: number,
  ): TimelineShiftCardMove[] {
    const centre = this.renderer.boardSlots()[slotIndex];
    if (!centre) return [];
    const layoutViewport = (
      this.renderer as unknown as { getLayout?: () => { viewport?: { width?: number } } }
    ).getLayout?.()?.viewport;
    const budget = supportPreviewFanBudget(centre.x, layoutViewport?.width);
    const moves: TimelineShiftCardMove[] = [];
    const stageSide = (side: BoardSide, support: SupportBonus): void => {
      const cardIds: string[] = [];
      for (const helper of support.helpers) {
        for (const member of stackMembers(state.board, helper.slotIndex, side)) {
          cardIds.push('spiritId' in member ? member.spiritId : member.adversaryId);
        }
      }
      const spreads = stackFanSpreads(cardIds.length, { budget });
      const y = centre.y + (side === 'player'
        ? RISING_BOARD_CARD_OFFSET
        : -RISING_BOARD_CARD_OFFSET);
      cardIds.forEach((cardId, index) => {
        const found = this.renderer.findBoardCardAtSlot(side, cardId);
        if (!found) return;
        const sprite = found.sprite;
        const spread = spreads[index] ?? { offset: 0, angle: 0 };
        moves.push({
          target: sprite,
          from: { x: sprite.x, y: sprite.y },
          to: { x: centre.x + spread.offset, y },
          fromRotation: sprite.rotation,
          toRotation: spread.angle,
          fromDepth: (sprite as unknown as { depth?: number }).depth ?? 0,
          toDepth: RISING_SUPPORT_PREVIEW_DEPTH
            + moves.length * RISING_SUPPORT_PREVIEW_DEPTH_STEP,
        });
      });
    };
    stageSide('player', request.playerSupport);
    stageSide('adversary', request.adversarySupport);
    return moves;
  }

  /**
   * Commit a legal player play through the existing uncontested/contested
   * path (after any confirmation gate has already accepted).
   */
  private commitLegalPlay(
    state: RisingState,
    played: PlayResult,
    play: readonly Spirit[],
    slotIndex: number,
    sources: ReadonlyMap<string, { x: number; y: number }>,
  ): LegalityResult {
    this.clearSelection();
    this.uiPhase = 'idle';

    // The placement may contest a slot immediately — resolve the cascade, fold
    // it into one undo step and present it beat by beat.
    const topOfPlay = played.placement?.spiritId ?? play[play.length - 1]!.id;
    // One placement event for the whole play (never one per card), carrying
    // every member, the slot and the resulting stack's depth and summed base
    // strength (parent AC4, RISE-0MVSRUG2000570ON). The totals are read from
    // the post-play board through the shared stack accessors.
    this.eventLog.placementAttempted(
      state.turn, 'player', topOfPlay, slotIndex, true, undefined, played.state.phase,
      {
        cards: orderSpiritPlay(play.map((spirit) => spirit.id)),
        stackDepth: stackDepth(played.state.board, slotIndex, 'player'),
        stackTotal: stackStrength(played.state.board, slotIndex, 'player'),
      },
    );
    // An enemy (adversary-owned) undefended moment on this slot was swept by
    // the placement: record it at the commit point so the removal is visible.
    const sweep = momentSweptByPlacement(state, slotIndex, 'player');
    if (sweep) this.recordMomentSweep(sweep, state.turn);
    const cascade = this.resolveProgressiveCascade(
      played.state,
      { side: 'player', slotIndex },
      'player-play',
    );
    this.recordProgressiveTranscript(state.turn, played.state, cascade, 'player-play');
    // Capture every `discard`-destination loser **before** the pairing repaint
    // below removes it from the board (AC1), so each disposal can fly from the
    // position the player saw it fight from.
    const disposalFlights = this.captureDisposalFlights(cascade);
    // A confirmed contest that resolved to **zero steps** is a voided slot:
    // the facing stacks cannot coexist, so the resolver fought nothing. Explain
    // it through the single rejection-feedback choke point with the
    // rules-layer reason, naming the blocking figures, instead of a silent
    // no-op behind the `No contemporaries` slot label
    // (RISE-0MY673591002LH6H). The reason helper reuses the coexistence
    // predicate, so the copy can never disagree with the void guard.
    if (
      cascade.resolution.steps.length === 0
      && this.isProspectiveContest(played, slotIndex)
    ) {
      const voidedReason = describeVoidedContestReason(
        stateBoardToLoopBoard(played.state),
        slotIndex,
      );
      if (voidedReason !== null) {
        this.animator.rejectPlacement(null, voidedReason);
      }
    }
    // One undo step: the placement plus every cascade fold. Every card of the
    // play flies from its own captured hand position. For a contested play the
    // command starts on the interim pre-resolution pairing and the settled
    // `cascade.next` is folded into this same step at the landing; an
    // empty-slot play commits its already-settled state outright.
    const contested = cascade.resolution.steps.length > 0;
    const command = new PlaceSpiritCommand(
      this,
      state,
      contested ? played.state : cascade.next,
      play.map((spirit) => ({
        spiritId: spirit.id,
        source: sources.get(spirit.id),
      })),
    );
    const continueCascade = (): void => {
      if (cascade.over) {
        this.finishProgressiveGame(cascade.next);
        return;
      }
      this.notifyTurnSettled(cascade.next, cascade.next.phase);
    };
    if (!contested) {
      // An empty-slot play has no contest to sequence: commit it, then hand the
      // turn on (the shared cascade entry immediately continues with no steps).
      if (sweep) this.renderer.holdDiscardPile?.(sweep.side);
      this.undoRedo.execute(command);
      if (sweep) this.presentMomentSweep(sweep);
      this.presentProgressiveCascade(played.state, cascade, disposalFlights, continueCascade);
      return legalAction();
    }
    // A contested play drives the **one** shared contested-placement sequencer,
    // exactly as the adversary's does (RISE-0MWMRBSHP003UMNO, parent AC4), so
    // the beats cannot drift by initiator. The order is interim-paint → hand →
    // slot flight → RISING_CASCADE_HOLD → settled repaint → face-off cascade:
    // the sequencer paints the interim `played.state` and every card flies from
    // its captured hand position on the commit tick; the settled `cascade.next`
    // is folded into the same one undo step and applied only at the landing plus
    // hold. The gate stays closed from the commit, so no input can interleave
    // with the flight, the hold or the beats.
    this.presentContestedPlacement({
      placed: played.state,
      cascade,
      disposalFlights,
      settle: () => {
        // The settled state lands at the landing as the same one undo step:
        // fold it in, register/apply it, and suppress the flight replay (the
        // cards already flew on the commit tick).
        command.foldSettle(cascade.next);
        command.skipFlightReplayOnce();
        this.undoRedo.execute(command);
      },
      onContinue: continueCascade,
      presentPlacement: (onLanding) =>
        this.presentPlayerContestedFlight(play, sources, onLanding),
    });
    return legalAction();
  }

  /**
   * Fly every card of a contested player play from its captured hand position
   * and open the face-off hold from the last landing (RISE-0MWMGCNPA0009ZTW
   * AC2/AC3).
   *
   * The interim pairing has already been painted by the shared sequencer, so
   * this only moves the freshly painted sprites back to their hand sources and
   * slides them onto the contested slot through the **one** placement entry
   * point (`animatePlacement` → `placeOnBoard`), on the same pace and audio as
   * the adversary's and the empty-slot flight. Every flight of the batch starts
   * on this tick and shares `RISING_ANIM_DURATION`, so the hold opens once, on
   * the last landing.
   *
   * @param onLanding the hook the last flight's `onComplete` runs; it schedules
   *        `RISING_CASCADE_HOLD` and, after it, the settled repaint and cascade.
   * @returns whether a flight started; `false` when every played card's board
   *          sprite is unavailable, so the sequencer degrades to the settled
   *          repaint with no hold and no hung gate (AC6).
   */
  private presentPlayerContestedFlight(
    play: readonly Spirit[],
    sources: ReadonlyMap<string, { x: number; y: number }>,
    onLanding: () => void,
  ): boolean {
    let started = 0;
    let landed = 0;
    const onEachLanding = (): void => {
      landed += 1;
      if (started > 0 && landed >= started) onLanding();
    };
    for (const spirit of play) {
      if (this.animatePlacement(spirit.id, sources.get(spirit.id), onEachLanding)) {
        started += 1;
      }
    }
    return started > 0;
  }

  // ── Shared presentation helpers ──────────────────────────

  /**
   * Run a beat of the cascade timeline, or immediately under reduced motion
   * (AC5). Presentation only — never mutates rules state.
   */
  private scheduleResolutionBeat(offset: number, fn: () => void): void {
    if (this.animator.reducedMotion) {
      fn();
      return;
    }
    this.scene.time.delayedCall(offset, fn);
  }

  /**
   * Queue the cascade continuation — the `onRoundCompleted` /
   * `onSpiritTurnSettled` / `onGameEnd` callbacks — until the presentation
   * completes (AC2). The final beat of {@link presentProgressiveCascade}
   * consumes it exactly once.
   */
  private deferResolutionContinuation(continuation: () => void): void {
    this.pendingResolutionContinuation = continuation;
  }

  // ── Adversary turn (one round) ───────────────────────────

  /**
   * Run the adversary's turn of the round.
   *
   * The adversary draws or places under the same cap by a deterministic policy
   * (`playAdversaryRound`). A placement that contests a slot runs the
   * immediate cascade; otherwise the round settles back to the idle phase so
   * the player can act again. Either way the round's card movement is
   * presented after the state is applied — a draw flies to the hand, a
   * placement is turned over in the hand and then slides face-up to its slot
   * (RISE-0MVN2IDVL002NA9C AC1/AC3, re-ordered by RISE-0MWBX68GF0066W77).
   *
   * The auto adversary continuation is held back by the controller gate while
   * a cascade presentation plays (AC3): the scene's `onSpiritTurnSettled` only
   * fires at the final beat, so this branch is defensive — a direct call during
   * the sequence is refused rather than repainting over the beats.
   */
  startAdversaryTurn(): AdversaryRoundResult {
    if (this.resolutionSequenceActive) {
      const state = this.getState();
      return {
        state,
        result: illegalAction('The end-of-round resolution is still playing.'),
        decision: 'place',
        draw: null,
        play: {
          state,
          result: illegalAction('The end-of-round resolution is still playing.'),
          adversaryId: null,
          slotIndex: null,
          adversaryVpGained: 0,
          faceOff: null,
          faceOffVpGained: 0,
        },
        discard: null,
        retire: null,
        moment: null,
      };
    }
    return this.startProgressiveAdversaryTurn();
  }

  /**
   * Animate the adversary's drawn card, when this round was a draw turn
   * (RISE-0MVCFRD8I007Z1W3 AC3). No-op for place turns — a placement has its
   * own flight ({@link animateAdversaryPlacement}) — and for missing ids.
   */
  private animateAdversaryDraw(result: AdversaryRoundResult): void {
    if (result.decision !== 'draw') return;
    const drawnId = result.draw?.drawn ?? null;
    if (drawnId === null) return;
    const layout = this.renderer.getLayout();
    this.animateAdversaryDeal(drawnId, {
      x: layout.adversaryDeck.center.x,
      y: layout.adversaryDeck.center.y,
    });
  }

  /** Record the adversary's play, draw and discard events when present. */
  private recordAdversaryRound(
    result: AdversaryRoundResult,
    stateOverride?: RisingState,
  ): void {
    // Emission must not depend on a transcript recorder being attached: with
    // only the emitter (or neither) the guard falls through correctly.
    if (!this.eventLog.hasSinks) return;
    const state = stateOverride ?? this.getState();
    const play = result.play;
    if (play.adversaryId !== null) {
      const adversary = this.adversaryById.get(play.adversaryId);
      this.eventLog.adversaryPlayed(
        state.turn,
        play.adversaryId,
        adversary?.name ?? play.adversaryId,
        adversary?.strength ?? 0,
        play.adversaryVpGained,
        state.adversaryVp,
        Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => slot).filter(
          (slot) => stackDepth(state.board, slot, 'adversary') > 0,
        ).length,
        play.slotIndex ?? undefined,
      );
      // The adversary's play is recorded as the same one-event-per-play
      // placement the player's play uses, so balance analysis reads both
      // sides through one schema (parent AC4, RISE-0MVSRUG2000570ON). The
      // depth and total come from the post-play state, before any cascade.
      if (play.slotIndex !== null) {
        this.eventLog.placementAttempted(
          state.turn,
          'adversary',
          play.adversaryId,
          play.slotIndex,
          true,
          undefined,
          undefined,
          {
            cards: play.adversaryIds ?? [play.adversaryId],
            stackDepth: stackDepth(play.state.board, play.slotIndex, 'adversary'),
            stackTotal: stackStrength(play.state.board, play.slotIndex, 'adversary'),
          },
        );
      }
    }
    // The adversary's draw is game-only (no transcript peer — documented
    // asymmetry); its id makes "adversary drew" distinguishable in the feed.
    if (result.draw?.drawn) {
      const drawnId = result.draw.drawn;
      this.eventLog.adversaryDrawn(
        state.turn,
        drawnId,
        this.adversaryById.get(drawnId)?.name ?? drawnId,
        state.adversaryHand.length,
      );
    }
    // The adversary's discard is recorded like the player's (side-qualified,
    // autosaved on the `discard` event — RISE-0MVLJDY46000S9I7 AC4).
    if (result.discard?.discarded) {
      const discardedId = result.discard.discarded;
      this.eventLog.discard(
        state.turn,
        'adversary',
        discardedId,
        this.adversaryById.get(discardedId)?.name ?? discardedId,
        state.adversaryHand.length,
      );
    }
    // The adversary's retire is recorded one `retire` event per retired card,
    // in stack order, at the commit point (RISE-0MWKLL48T000UUOO, parent AC5).
    if (result.retire && result.retire.retired.length > 0 && result.retire.slotIndex !== null) {
      const slotIndex = result.retire.slotIndex;
      for (const retiredId of result.retire.retired) {
        this.eventLog.retire(
          state.turn,
          'adversary',
          retiredId,
          this.adversaryById.get(retiredId)?.name ?? retiredId,
          slotIndex,
        );
      }
    }
  }

  // ── Immediate face-off cascade (progressiveFaceOff / instantFaceOff) ──
  //
  // The mechanic set below resolves a contested slot the moment it forms and,
  // on slot 0, clears both cards, shifts the timeline left and cascades. The
  // controller owns the loop wiring for **both** flag mechanics: it folds the
  // pure rules resolution into the state, evaluates the new end condition after
  // every action, records the transcript synchronously (so reduce-motion or
  // skipped animation can never lose an event, AC5) and replays the per-step
  // presentation on the existing beat cadence (AC2). Only the **disposal**
  // differs between them (`instantFaceOff` sends every resolved card to its
  // owner's deck bottom / discard), and that policy lives in the pure rules
  // layer, so no arithmetic or cadence code forks here.

  /**
   * Resolve the immediate contests a placement formed and settle the round.
   *
   * The pure rules layer ({@link resolveImmediateFaceOffs}) decides every step;
   * the controller only folds the per-step records into the state through the
   * additive `resolve-slot` / `shift-timeline` events (the rules state settles
   * immediately). `resolve-slot` also folds each step's **disposals** into the
   * owner's zones, so under `instantFaceOff` the winner's deck-bottom and the
   * loser's discard entry are part of the same all-or-nothing fold. After the
   * cascade the end condition is evaluated
   * ({@link evaluateProgressiveEndCondition}): when a side can make no legal
   * action, or a single side has completed the whole-timeline wall (Q2=A), the
   * state settles to `game-over`, otherwise the round returns to
   * `idle` — a full side simply cannot place more, and the match continues
   * until a wall or immobility ends it.
   */
  private resolveProgressiveCascade(
    placedState: RisingState,
    placement: ImmediatePlacement,
    direction: 'player-play' | 'adversary-play',
  ): ProgressiveCascade {
    // The session seed, so an attrition equal-strength tie-break (and every step
    // of a slot-0 cascade) replays identically for the same match seed
    // (RISE-0MVXY8J160004XZC). Harmless with the attrition ruleset off: the
    // stream is never consulted.
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(placedState),
      placement,
      { seed: placedState.seed },
    );
    let next = placedState;
    for (const step of resolution.steps) {
      const resolved = transition(next, { type: 'resolve-slot', direction, resolution: step });
      if (!resolved.result.legal) break;
      next = resolved.state;
      if (step.shifted) {
        const shifted = transition(next, { type: 'shift-timeline' });
        if (!shifted.result.legal) break;
        next = shifted.state;
      }
    }
    // The end-of-action decision now owns the final-chance grant: a completed
    // wall grants the opponent its single final turn instead of ending the
    // match, and a pending chance settles or clears at the end of the final
    // turn (RISE-0MX1TBYQ4005NWI3).
    const checked = this.applyProgressiveEndCheck(next, true);
    return {
      next: checked.state,
      resolution,
      evaluation: checked.evaluation,
      over: checked.over,
    };
  }

  /**
   * Settle an action back to `idle` so the other side may act.
   *
   * A placement (or discard) leaves the pure state in `draw` / `place` /
   * `discard`; an `end-turn` transition normalises it.
   */
  private settleProgressivePhase(
    state: RisingState,
    parkDrawnTurn = false,
  ): RisingState {
    const next = state;
    // Under draw-and-play a drawn turn is never auto-settled here — the side
    // continues with a follow-up action (RISE-0MX1UKVAG0091C9L). The turn-draw
    // ruleset parks a drawn turn the same way so the player acts or passes
    // (RISE-0MXN5P4SS004IK3H AC4, RISE-0MXN5P2Q100756OO AC5). `parkDrawnTurn` is
    // set only by that automatic turn-start draw, so the manual-draw path under
    // the draw-and-play ruleset is untouched.
    if (next.phase === 'draw' && (getDrawAndPlay() || parkDrawnTurn)) return next;
    if (next.phase === 'draw' || next.phase === 'place' || next.phase === 'discard') {
      const ended = transition(next, { type: 'end-turn' });
      if (ended.result.legal) return ended.state;
    }
    return next;
  }

  /**
   * Evaluate the match end condition after a non-cascade action (a draw or a
   * discard) and settle the round. A draw or discard can empty a side's hand
   * while its deck is already spent, so this runs after **every** action — the
   * end condition (a side with no legal action, or a completed whole-timeline
   * wall — Q2=A, RISE-0MW7V58ZP0058NMI), shared by `progressiveFaceOff` and
   * `instantFaceOff` (parent AC6). The wall ends a match the moment a single
   * side completes it.
   */
  private applyProgressiveEndCheck(
    state: RisingState,
    turnEnded = true,
    parkDrawnTurn = false,
  ): {
    readonly state: RisingState;
    readonly over: boolean;
    readonly evaluation: ProgressiveEndConditionEvaluation;
  } {
    // A pending final chance is settled at the **end** of the opponent's final
    // turn (RISE-0MX1TBYQ4005NWI3): a win or an exact tie broke the wall → clear
    // the grant and continue; the wall still stands → settle the match through
    // the composed outcome. `turnEnded` is false for a draw-and-play draw, whose
    // turn continues with a follow-up action.
    if (state.finalChance !== null && turnEnded) {
      const settlement = evaluateFinalChanceSettlement(state);
      if (settlement.broken) {
        const cleared = transition(state, { type: 'clear-final-chance' });
        const next = cleared.result.legal ? cleared.state : state;
        const after = evaluateProgressiveEndCondition(next);
        if (after.over) {
          this.presentFinalChanceBanner({ ...next, phase: 'game-over', gameOver: true });
          return {
            state: { ...next, phase: 'game-over', gameOver: true },
            over: true,
            evaluation: after,
          };
        }
        return {
          state: this.settleProgressivePhase(next, parkDrawnTurn),
          over: false,
          evaluation: after,
        };
      }
      if (settlement.settle) {
        this.presentFinalChanceBanner({ ...state, phase: 'game-over', gameOver: true });
        return {
          state: { ...state, phase: 'game-over', gameOver: true },
          over: true,
          evaluation: evaluateProgressiveEndCondition(state),
        };
      }
    }
    // No pending chance: the wall now grants one instead of ending the match.
    const evaluation = evaluateProgressiveEndCondition(state);
    if (evaluation.over) {
      this.presentFinalChanceBanner({ ...state, phase: 'game-over', gameOver: true });
      return {
        state: { ...state, phase: 'game-over', gameOver: true },
        over: true,
        evaluation,
      };
    }
    if (evaluation.finalChanceDue && evaluation.controllingSide !== null) {
      // Record the grant and keep the match alive: the opponent is owed exactly
      // one final turn. Settle the phase so the turn passes to that opponent.
      const granted = transition(state, {
        type: 'grant-final-chance',
        wallSide: evaluation.controllingSide,
      });
      const next = granted.result.legal ? granted.state : state;
      this.presentFinalChanceBanner(next);
      return { state: this.settleProgressivePhase(next, parkDrawnTurn), over: false, evaluation };
    }
    this.presentFinalChanceBanner(state);
    return {
      state: this.settleProgressivePhase(state, parkDrawnTurn),
      over: false,
      evaluation,
    };
  }

  /**
   * Surface the dedicated final-chance banner (RISE-0MX1TBYQ4005NWI3 AC6).
   *
   * Shows the neutral banner while a grant is pending and clears it once the
   * chance settles or is broken. Optional-called so a headless/mock renderer
   * without the banner surface is a safe no-op.
   */
  private presentFinalChanceBanner(state: RisingState): void {
    // The banner is a live-turn warning, never a game-over banner: clear it as
    // soon as the match is settled (the end-state copy names the survived
    // chance instead).
    if (state.gameOver || state.phase === 'game-over') {
      this.renderer.clearFinalChanceIndication?.();
      return;
    }
    const copy = risingFinalChanceCopy(state);
    if (copy === null) {
      this.renderer.clearFinalChanceIndication?.();
      return;
    }
    this.renderer.showFinalChanceIndication?.(copy);
  }

  /**
   * Record a cascade's transcript synchronously (AC3/AC5).
   *
   * Called when the rules state settles — before any presentation beat is
   * scheduled — so reducing motion, skipping animations or a missing
   * renderer/animator all still leave a complete transcript (AC5).
   */
  private recordProgressiveTranscript(
    turn: number,
    placedState: RisingState,
    cascade: ProgressiveCascade,
    direction: 'player-play' | 'adversary-play',
  ): void {
    if (cascade.resolution.steps.length === 0) return;
    // One record-and-emit call for the whole cascade: the transcript closure
    // plus the per-step immediate-face-off / VP award / both-card-vp /
    // timeline-shift emissions, in transcript order (never from the beats).
    this.eventLog.progressiveResolution(turn, cascade.resolution, {
      direction,
      startingPlayerVp: placedState.playerVp,
      startingAdversaryVp: placedState.adversaryVp,
    });
  }

  /**
   * Sequence one **contested** placement for either initiator — the single
   * contested-placement routine (RISE-0MWMRBSHP003UMNO, parent AC4, producer
   * Q3=B).
   *
   * Both `commitPlay` and `startProgressiveAdversaryTurn` call this and own no
   * beat ordering of their own, so the two initiators cannot drift by initiator
   * again. The routine owns the whole pre-window wiring the beat parity matrix
   * (RISE-0MWMRBRFR0094KR0) reports as one shared path:
   *
   * 1. **Pre-resolution pairing repaint.** The board the rules formed for the
   *    play is painted **without** a round boundary and **without** a settle
   *    notification: the attacker sits beside its defender on the contested
   *    slot and the settled outcome is not shown yet. Presentation only: the
   *    rules state is already resolved and the transcript already recorded. One
   *    boundary, one settle and one autosave per contested placement follow, at
   *    the state that actually settled (the discard/retire
   *    transient-application contract). The plain repaint leaves the attacker
   *    beside its defender for the flight to start from.
   * 2. **Placement motion.** The side's placement hook runs next — the
   *    adversary turns its card over in the hand and then slides it face-up to
   *    its slot; its reveal-in-hand prelude is a property of its hidden hand,
   *    never a sequencing fork, so it lives inside that hook. The player flies
   *    every card of the batch from its captured hand position. A side with no
   *    flight (a missing sprite) settles on this tick: no flight means no hold
   *    and no added delay, never a wait for motion that cannot run.
   * 3. **Hold.** The flight's **landing** (never its start) opens the existing
   *    `RISING_CASCADE_HOLD`; under reduced motion nothing is scheduled and the
   *    settled state lands on the commit tick.
   * 4. **Settled repaint** through the caller's own state choke point, which
   *    raises the round boundary and the settle exactly once, then
   * 5. the shared {@link presentProgressiveCascade} presents the beats (the
   *    `instantFaceOff` VP-pop-only fallback included, identically on both
   *    paths).
   *
   * The resolution gate closes for the whole sequence — from the commit, not
   * from the landing — so no input can interleave with the flight, the hold or
   * the beats. The release-beat hand-off keeps its per-initiator kind: the
   * adversary hands on through `onRoundCompleted`, the player through
   * `notifyTurnSettled`.
   */
  private presentContestedPlacement(sequence: ContestedPlacementSequence): void {
    this.lastImmediateResolution = sequence.cascade.resolution;
    // Input stays blocked from the commit through the flight, the hold and the
    // cascade — never only from the first beat.
    this.resolutionSequenceActive = true;

    // 1. Paint the pairing the rules formed, before the outcome is shown. The
    // repaint is deliberately interim: no round boundary and no settle
    // notification, so the turn completes and settles exactly once.
    this.setState(sequence.placed);
    this.refresh();

    // 4./5. The settled state lands, and the shared cascade presents from it.
    const settleAndPresent = (): void => {
      sequence.settle();
      this.presentProgressiveCascade(
        sequence.placed,
        sequence.cascade,
        sequence.disposalFlights,
        sequence.onContinue,
      );
    };

    // 2./3. The side's placement motion. A side without one settles on this
    // tick: the player's contested flight settles at its landing plus hold.
    const presentPlacement = sequence.presentPlacement;
    if (!presentPlacement) {
      settleAndPresent();
      return;
    }
    if (this.animator.reducedMotion) {
      // The snap has no travel and no added hold delay: the placement snaps to
      // its slot and the settled state and every cascade beat land on the same
      // tick.
      presentPlacement(() => undefined);
      settleAndPresent();
      return;
    }
    const onLanding = (): void => {
      this.scheduleResolutionBeat(RISING_CASCADE_HOLD, settleAndPresent);
    };
    if (!presentPlacement(onLanding)) {
      // A missing/removed attacker sprite degrades to the settled repaint, so
      // the round still lands with no orphaned flight and no hung gate.
      settleAndPresent();
    }
  }

  /**
   * Present a settled cascade beat by beat (AC1/AC2).
   *
   * The rules state and the transcript are already settled; this only paints:
   * one lurch of the timeline on the commit tick (the surviving cards slide
   * from their pre-cascade slots to their post-shift slots), then one fight
   * beat per resolved step on the existing per-slot cadence
   * ({@link cascadeStepOffset}) with the slot-0 both-card indication and VP
   * pop. Under reduced motion every beat lands on the same tick and the slide
   * snaps (AC5); the gate releases on the last step's synchronous stage clear.
   *
   * The placement motion is already over by the time these beats play: the
   * shared sequencer applies the settled state at the flight's landing plus
   * `RISING_CASCADE_HOLD`, so the cascade presents the resolution **after** the
   * placement flight rather than owning it (RISE-0MWMCVM1E005MS54).
   *
   * The **disposal** (`instantFaceOff`) flies each losing card from the board
   * position it fought on to its **owner's** discard pile, on that step's own
   * beat (RISE-0MW3MIV5U0031FK9 AC1–AC6). The settled repaint removes every
   * disposed card, so `disposalFlights` holds the sprites captured **before**
   * that repaint (and the positions they stood on); a step with no capture — a
   * tie's mutual destruction, a `deck`-destination winner, or a sprite that was
   * already gone — simply presents the settled repaint, as before (AC5/AC7).
   * The flight runs inside the step's existing beat window; the gate release
   * waits for the **last** step's disposal flights to land before it opens, so
   * the hold is never cut short. The `card-disposal` transcript events remain
   * the assertable record of where each card went.
   */
  private presentProgressiveCascade(
    beforeCascade: RisingState,
    cascade: ProgressiveCascade,
    disposalFlights: ReadonlyMap<number, readonly CapturedDisposal[]>,
    onContinue: () => void,
  ): void {
    this.lastImmediateResolution = cascade.resolution;
    const steps = cascade.resolution.steps;
    if (steps.length === 0) {
      // A zero-step (voided) cascade presents nothing: release any gate still
      // held by an earlier step of this action (the confirmation gate), so the
      // settled board accepts the next action (RISE-0MY6734P7003EDQV).
      if (this.resolutionSequenceActive) {
        this.deferResolutionContinuation(onContinue);
        this.releaseResolutionGate();
        return;
      }
      onContinue();
      return;
    }

    this.resolutionSequenceActive = true;
    this.pendingGateRelease = null;
    this.deferResolutionContinuation(onContinue);

    if (steps.some((step) => step.shifted)) {
      this.renderer.showTimelineShiftIndication();
      this.slideTimelineShift(beforeCascade, cascade.next);
    }

    // The gate release is driven by the **last step's arena tail** (the finale
    // of its stage clear), not the fixed cascade offset: a long duel exit plus
    // the stage clear can outlast {@link cascadeReleaseOffset}, and releasing
    // early would let the adversary act over a still-animating arena
    // (RISE-0MXAQY9PE0073DDA AC1/AC2). Reduced motion fires the stage clear
    // synchronously, so the same hook releases on that tick (AC4).
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      this.releaseResolutionGate();
    };
    // The last step's arena tail starts its disposal flights on its final beat;
    // hold the gate release until they land, so the safety net above never cuts
    // a live flight short (the release runs when the last landing settles, and
    // an interrupted flight is covered by the safety net when it does).
    const requestRelease = (): void => {
      if (this.pendingDisposalLandings.size > 0) {
        this.pendingGateRelease = release;
        return;
      }
      release();
    };

    const lastIndex = steps.length - 1;
    let arenaTailPending = false;
    steps.forEach((step, index) => {
      const flights = disposalFlights.get(index) ?? [];
      const isLast = index === lastIndex;
      this.scheduleResolutionBeat(cascadeStepOffset(index), () => {
        const staged = this.paintCascadeStep(
          step,
          cascade.next,
          flights,
          isLast ? requestRelease : undefined,
          beforeCascade,
        );
        if (isLast && staged) arenaTailPending = true;
      });
    });

    // Static settlement: a renderer with no arena stages no tail, so the gate
    // still releases on the derived offset (AC2). When the last step did stage
    // the arena, its stage clear owns the release — the flag is set when that
    // step's beat starts, always before this offset fires.
    this.scheduleResolutionBeat(cascadeReleaseOffset(steps.length), () => {
      if (arenaTailPending) return;
      requestRelease();
    });
  }

  /**
   * Paint one cascade step: the face-off indication, the slot-0 both-card
   * indication and the beat for the step's **outcome** (AC1).
   *
   * `outcome` is the branch key (RISE-0MVRMID1B0098HAY): a decided step plays
   * the winner's fight beat and, on a slot-0 both-card resolution, its VP pop;
   * a **tied** step plays the mutual destruction instead — both tied cards
   * struck down together on the arena, with no winner to lunge and no VP to
   * pop. Neither branch reads the nullable `winner`/`loser` fields, so a draw
   * can never be presented as a win for a side. Both classes take the **same**
   * path: the arena (RISE-0MWR0QDFW002I4LZ, charted by RISE-0MWMPAW9P002DGZF).
   * A renderer that cannot stage the arena settles **statically** on the
   * resolved board: the retired in-place stand-off beat is unreachable, so a
   * missing stage can never quietly replay it.
   *
   * The attacker sprite is resolved against the **settled** board by card id
   * (a later shift may have moved or removed the winner), so a removed winner
   * simply skips the attack travel while its indication and VP award still
   * present. Presentation only: no rules state is touched.
   *
   * Under reduced motion (parent AC8, RISE-0MWC4CA23006YAD7) the step's
   * presentation snaps: the indication above already carries every strength
   * value and outcome on the commit tick, the decided fight beat collapses to
   * its audio (slash SFX and VP pop) delivered through the retained
   * {@link TheRisingAnimator.attackCard} no-travel mode and
   * {@link TheRisingAnimator.popVp} beats, and the tie strokes and the
   * disposal flights are skipped outright — the settled repaint and
   * the panel's read-outs carry them. The sequenced duel never runs on this
   * path.
   *
   * `disposalFlights` are this step's captured `discard`-destination losers
   * (`instantFaceOff`, RISE-0MW3MIV5U0031FK9 AC2): each flies from the board
   * position it fought on to its **owner's** discard pile centre on this same
   * beat, and is destroyed on landing. A tied step never carries any (its
   * mutual-destruction beat presents both cards leaving, AC5), and a step with
   * no capture simply keeps the settled repaint.
   */
  private paintCascadeStep(
    step: ImmediateFaceOffStep,
    settled: RisingState,
    disposalFlights: readonly CapturedDisposal[] = [],
    onArenaSettled?: () => void,
    preResolution?: RisingState,
  ): boolean {
    const battle: SlotFaceOff = {
      slotIndex: step.slotIndex,
      playerId: step.playerId,
      adversaryId: step.adversaryId,
      playerStrength: step.playerStrength,
      adversaryStrength: step.adversaryStrength,
      playerMembers: step.playerMembers,
      adversaryMembers: step.adversaryMembers,
      playerBaseStrength: step.playerBaseStrength,
      adversaryBaseStrength: step.adversaryBaseStrength,
      playerSupport: step.playerSupport,
      adversarySupport: step.adversarySupport,
      playerTotal: step.playerTotal,
      adversaryTotal: step.adversaryTotal,
      tie: step.tie,
      // The immediate step carries its own three-state outcome
      // (RISE-0MVRMI9F0007HXBW): a tied slot has no winner or loser, so both
      // are `null` rather than a side being invented.
      outcome: step.outcome,
      winner: step.outcome === 'tie' ? null : step.outcome,
      loser: step.outcome === 'tie' ? null : step.outcome === 'player' ? 'adversary' : 'player',
      loserCardId: step.loserCardId,
      removedCardIds: step.removedCardIds,
      playerVp: step.playerVp,
      adversaryVp: step.adversaryVp,
      playerRemovedStrength: step.playerRemovedStrength ?? 0,
      adversaryRemovedStrength: step.adversaryRemovedStrength ?? 0,
      // The symmetric exchange rides along to the presentation layer: each
      // side's dealt damage and every absorption, so the renderer animates the
      // collapse from this record alone — the controller re-derives nothing.
      // The state fold receives the same step record, where the **persistable**
      // half is `strengthReductions` (the surviving members' reduced strength).
      exchange: step.exchange,
    };
    const indication = this.renderer.showFaceOffIndication(battle);
    if (indication) {
      this.animator.revealFaceOffIndication(indication.container);
    }

    // The both-card award belonged to the legacy slot-0 own-stack rule, retired
    // by Q9/AC4 (RISE-0MWKP0U1U008KN6T): `step.bothCardVp` is always `false`, so
    // this presentation branch is retained only for older records.
    if (step.bothCardVp && step.outcome !== 'tie') {
      const bothCard = this.renderer.showBothCardVpIndication(
        step.slotIndex,
        step.outcome,
        step.ownStrengthVp,
      );
      if (bothCard) {
        this.animator.revealFaceOffIndication(bothCard.container);
      }
    }

    const slotCentre = this.renderer.boardSlots()[step.slotIndex];
    // The **decided** step's duel geometry — the winner's live board sprite
    // and its strike point — is resolved once here for the reduced-motion
    // audio snap, so the audio beats never read the settled board differently
    // from the arena (parent AC8). A removed winner simply contributes no
    // travel while its indication and VP award still present.
    const duel = step.outcome === 'tie'
      ? undefined
      : this.resolveStepWinnerGeometry(
          step as ImmediateFaceOffStep & { readonly outcome: 'player' | 'adversary' },
          settled,
          slotCentre,
        );

    if (this.animator.reducedMotion) {
      // Reduced-motion snap (parent AC8): the face-off resolves on this tick
      // — no flights, no slash strokes, no crumble. The face-off indication
      // (and the both-card indication above) landed instantly and already
      // carries every strength value and outcome, so the decided step's fight
      // beat collapses to its **audio** — the slash SFX and the VP pop still
      // play (the animator's reduced-motion contract), so nothing is lost
      // (AC3/AC6). The audio is delivered on the **retained** beats because
      // the retired in-place beat used to carry it (RISE-0MWR0QDFW002I4LZ AC5):
      // `attackCard` plays the slash in its no-travel reduced-motion mode and
      // `popVp` the slot-0 both-card award. The tie strokes and the disposal
      // flights are pure travel that carries nothing the
      // panel's read-outs and the settled repaint do not already paint, so
      // they are skipped outright (AC4/AC5). The choreographed duel never runs
      // here.
      if (duel) {
        if (step.ownStrengthVp > 0) {
          this.animator.popVp(step.ownStrengthVp, duel.winner, slotCentre
            ? { x: slotCentre.x, y: slotCentre.y - RISING_BOARD_CARD_OFFSET }
            : undefined);
        }
        if (duel.attacker && duel.target) {
          this.animator.attackCard({
            attacker: duel.attacker as unknown as RisingCardTarget,
            target: duel.target,
          });
        }
      }
    }

    // **One presentation path** (RISE-0MWR0QDFW002I4LZ): every step — decided
    // or drawn, supported or not — presents through the arena. The arena
    // already carries a draw (`arenaDuelSequence` reports `tie: true` **with
    // pairs**, and the animator's `duelPairs` plays them as one mutual clash
    // whose attack beats and paired crumble the decided steps use), so a draw is
    // never a second, quieter class of stand-off. When the renderer cannot stage
    // the arena (a headless/replay renderer with no stage to paint) the step
    // settles **statically** on the resolved board the settled repaint already
    // paints: the retired in-place beat is unreachable, the held discard piles
    // are released, and the gate still releases on the derived offset.
    // Under reduced motion the arena is still shown — statically (parent AC5,
    // producer Q3: B): no fade, no lift, no strokes, no flights, and it
    // settles on this same tick.
    if (
      this.presentArenaStep(
        step,
        slotCentre,
        disposalFlights,
        onArenaSettled,
        preResolution,
      )
    ) {
      return true;
    }

    // **Static settlement** when the renderer cannot stage the arena. The
    // settled repaint already paints the resolved board, so the step adds no
    // beat; the one thing it must still do is give back the discard piles
    // `captureDisposalFlights` held for this step's disposals — without the
    // flight there is nothing left to release them, and a held pile would show
    // the card underneath forever (AC3: no stuck discard pile). The release
    // repaints the pile from the already-settled state, so nothing travels.
    for (const side of new Set(disposalFlights.map((flight) => flight.side))) {
      this.renderer.releaseDiscardPile(side);
    }
    return false;
  }

  /**
   * Fade every card the step removed that no other presentation beat already
   * consumes (RISE-0MWOW79BQ009FSCQ, parent AC1–AC5; documented by
   * RISE-0MWOW7KL1003UFAW AC2/AC3).
   *
   * The settled repaint runs **before** any beat, so a removed card is already
   * gone from the renderer's tracked sprites by the
   * time its step presents: each card is resolved by id from the live board
   * sprite, else re-staged as the disposable copy a disposal flight already
   * uses — never invented from the settled board (parent AC2). The batch then
   * plays the one two-phase crumple-and-throw exit per card
   * ({@link TheRisingAnimator.crumbleCards}), thrown away from each card's own
   * row, so a flightless removed card exits exactly like a paired duel defender.
   *
   * Excluded, because their own beat already presents the removal:
   *
   * - **a captured disposal flight** — a `discard`-destined card flies to its
   *   pile and is destroyed on landing; it is never also faded (parent AC3);
   * - **the cards another beat consumed** (`alreadyPresented`) — every staged
   *   participant is excluded: a paired defender crumbles through
   *   `duelPairs`, and since the all-participant rows (RISE-0MXUB0ULW007RC7A)
   *   a removed supporter is staged too, so its removal plays through the
   *   duel's straggler pass (parent AC1);
   * - **a tie's contesting stacks** — both tied cards keep the arena's
   *   mutual-destruction clash leaves both tied cards leaving together (parent
   *   AC3). The tie branch still adds the tied members defensively: the
   *   all-participant rows stage a tie's swept supporters as removed
   *   stragglers, and the exit beat must never double-play a removal the
   *   straggler pass already presented.
   *
   * Under reduced motion nothing new travels: the settled repaint paints the
   * removal on the commit tick, so no crumple or throw is scheduled (parent
   * AC4). Every card keeps its own truth — the beat plays where it fought, and
   * a card the
   * record keeps is never in `removedCardIds` and so is never faded (parent
   * AC2). A removed card whose sprite cannot be resolved is skipped, never
   * invented (parent AC5).
   *
   * Presentation only: the rules layer already removed every card, so this
   * reads the step record and writes no state.
   */
  private fadeFlightlessRemovedCards(
    step: ImmediateFaceOffStep,
    disposalFlights: readonly CapturedDisposal[],
    alreadyPresented: readonly string[] = [],
  ): void {
    if (this.animator.reducedMotion) return;
    const flown = new Set(disposalFlights.map((flight) => flight.cardId));
    const presented = new Set(alreadyPresented);
    if (step.outcome === 'tie') {
      // Defensive: the arena's tied pair clash presents both tied stacks (the
      // shared `duelExchange` beat through `duelPairs`), and the
      // all-participant rows stage a tie's swept supporters as removed
      // stragglers, so `alreadyPresented` already carries every participant.
      // The tied members are added here regardless, so the exit beat can never
      // double-play a removal the straggler pass already presented.
      for (const cardId of [
        ...step.playerMembers.map((member) => member.cardId),
        ...step.adversaryMembers.map((member) => member.cardId),
      ]) {
        presented.add(cardId);
      }
    }
    const slots = this.renderer.boardSlots();
    const targets: CardExitTarget[] = [];
    /** Stand-in copies the beat created; destroyed once the last card lands. */
    const ghosts: Array<{ destroy?: () => void }> = [];
    for (const cardId of step.removedCardIds) {
      if (flown.has(cardId) || presented.has(cardId)) continue;
      const seat = this.removedCardSeat(step, cardId);
      if (!seat) continue;
      const found = this.renderer.findBoardCardAtSlot(seat.side, cardId);
      if (found) {
        targets.push({
          target: found.sprite as unknown as RisingCardTarget,
          side: seat.side,
        });
        continue;
      }
      const slotCentre = slots[seat.slotIndex];
      if (!slotCentre) continue;
      // The fought cell, offset to the card's side — the same geometry the duel
      // and disposal staging use, so a re-staged card crumbles where it stood.
      const fought = {
        x: slotCentre.x,
        y: slotCentre.y
          + (seat.side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
      };
      const ghost = this.renderer.createDisposalFlightGhost(
        seat.side,
        cardId,
        fought,
        seat.displayedStrength,
      );
      if (!ghost) continue;
      ghosts.push(ghost as unknown as { destroy?: () => void });
      targets.push({
        target: ghost as unknown as RisingCardTarget,
        side: seat.side,
      });
    }
    if (targets.length === 0) return;
    this.animator.crumbleCards(targets, () => {
      for (const ghost of ghosts) ghost.destroy?.();
    });
  }

  /**
   * Resolve one removed card's side, fought slot and displayed strength from
   * the step record alone (RISE-0MWOW79BQ009FSCQ, parent AC2).
   *
   * The record names no side for `removedCardIds`, so the side is read from the
   * places that do: a recorded disposal (every `instantFaceOff` removal carries
   * its owner's destination), the contested stacks, or a contributing
   * supporter (whose own adjacent slot the record names, so a swept supporter
   * leaves from where it stood rather than from the contested cell). Returns
   * `undefined` for a card the record cannot place — the caller skips it rather
   * than inventing a sprite.
   */
  private removedCardSeat(
    step: ImmediateFaceOffStep,
    cardId: string,
  ): { readonly side: BoardSide; readonly slotIndex: number; readonly displayedStrength?: number } | undefined {
    const disposal = step.disposals.find((entry) => entry.cardId === cardId);
    for (const side of ['player', 'adversary'] as const) {
      const members = side === 'player' ? step.playerMembers : step.adversaryMembers;
      const member = members.find((entry) => entry.cardId === cardId);
      if (member) {
        return {
          side,
          slotIndex: step.slotIndex,
          displayedStrength: member.strength,
        };
      }
      const support = side === 'player' ? step.playerSupport : step.adversarySupport;
      const helper = support.helpers.find((entry) => entry.cardId === cardId);
      if (helper) {
        return {
          side,
          slotIndex: helper.slotIndex,
          displayedStrength: helper.strength,
        };
      }
    }
    if (disposal) return { side: disposal.side, slotIndex: step.slotIndex };
    return undefined;
  }

  /**
   * Present a face-off step on the full-screen arena (RISE-0MWGQMF08001EN5V,
   * parent AC1/AC4).
   *
   * The sequence is derived entirely from the resolved step record — it never
   * reads or writes rules state, so the settled board, VP, transcript and
   * end-condition evaluation are exactly what the rules layer produced:
   *
   * 0. **Entry badges** — before the reveal, every staged card's badge is
   *    painted to the strength its row card holds **going in**
   *    (`ArenaRowCard.strength`, the record's pre-resolution value), because the
   *    settled repaint built the live sprites at their post-attrition value
   *    (RISE-0MWNE4ZH3008AACX AC1). The per-exchange repaint then carries each
   *    badge down to the recorded final value.
   * 1. **Reveal** — the backdrop fades in while each staged card lifts from its
   *    board slot into its row seat (`composeArenaRows`).
   * 2. **Duels** — the weakest pair duels first with the existing exchange
   *    beat, repeating until the recorded resolution is complete (a tie keeps
   *    the tie's mutual clash). Under reduced motion the outcome is
   *    painted straight on with no strokes or flights.
   * 3. **Clear** — the backdrop fades out and the surviving cards fly home to
   *    their timeline slots; removed cards never return.
   *
   * Returns `false` when no card of the contest can be staged (nothing on the
   * board to lift, or a renderer with no arena bands/backdrop): the caller then
   * settles **statically** on the resolved board the settled repaint already
   * painted — the retired in-place stand-off beat is never reached — and the
   * existing derived release offset opens the gate.
   */
  private presentArenaStep(
    step: ImmediateFaceOffStep,
    slotCentre: { readonly x: number; readonly y: number } | undefined,
    disposalFlights: readonly CapturedDisposal[],
    onArenaSettled?: () => void,
    preResolution?: RisingState,
  ): boolean {
    const layout = this.renderer.getLayout();
    const arenaBands = layout?.arena;
    // Degrade to a static settlement when the arena is not painted on this
    // renderer (a headless harness, or a layout without the arena zones): the
    // arena is an enrichment, never a prerequisite for resolving a face-off,
    // and no in-place beat stands in for it.
    if (
      !arenaBands?.adversaryRow
      || !arenaBands?.playerRow
      || typeof this.renderer.revealArenaBackdrop !== 'function'
      || typeof this.renderer.hideArenaBackdrop !== 'function'
    ) {
      return false;
    }
    const rows: ArenaRows = composeArenaRows(
      step,
      {
        adversaryRow: arenaBands.adversaryRow,
        playerRow: arenaBands.playerRow,
      },
      preResolution
        ? {
            supporterCardId: (side, slotIndex, stackIndex) => {
              const member = stackMembers(
                preResolution.board,
                slotIndex,
                side,
              )[stackIndex];
              if (!member) return undefined;
              return 'spiritId' in member ? member.spiritId : member.adversaryId;
            },
          }
        : undefined,
    );

    // Resolve every composed row card onto its live sprite **by card id** — the
    // record names cards, and a shift can move a slot between record and
    // presentation, so the id is the only safe handle.
    interface StagedCard {
      readonly card: ArenaRowCard;
      readonly side: BoardSide;
      readonly slotIndex: number;
      readonly sprite: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform;
    }
    const boardSlots = this.renderer.boardSlots();
    const staged = new Map<string, StagedCard>();
    /** Stand-in sprites created for cards the settled board no longer holds. */
    const ghosts: Array<{ destroy?: () => void }> = [];
    for (const side of ['adversary', 'player'] as const) {
      for (const card of rows[side]) {
        const found = this.renderer.findBoardCardAtSlot(side, card.cardId);
        if (found) {
          staged.set(`${side}:${card.cardId}`, {
            card,
            side,
            slotIndex: found.slotIndex,
            sprite: found.sprite,
          });
          continue;
        }
        // The card has already left the board (the losing stack under
        // `progressiveFaceOff` leaves with the resolution), but the arena still
        // stages the whole contest: stand a disposable ghost where the card
        // fought so the row is the record's row and never a partial one.
        const slotCentre = boardSlots[card.slotIndex];
        const fought = slotCentre
          ? {
              x: slotCentre.x,
              y: slotCentre.y
                + (side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
            }
          : { x: card.seat.x, y: card.seat.y };
        const ghost = this.renderer.createDisposalFlightGhost(
          side,
          card.cardId,
          fought,
          card.strength,
        );
        if (!ghost) continue;
        ghosts.push(ghost as unknown as { destroy?: () => void });
        staged.set(`${side}:${card.cardId}`, {
          card,
          side,
          slotIndex: card.slotIndex,
          sprite: ghost as unknown as Phaser.GameObjects.GameObject
            & Phaser.GameObjects.Components.Transform,
        });
      }
    }
    if (staged.size === 0) return false;
    const stagedCards = [...staged.values()];

    // Entry-badge restore (RISE-0MWNE4ZH3008AACX AC1): the settled repaint
    // built every live board sprite at its **post-attrition** value, so a card
    // the contest lowered would otherwise show its end strength from the first
    // frame. Paint each staged card's badge back to the strength its row card
    // holds **going in** (the resolution record's pre-resolution value) before
    // the reveal lifts it; the existing per-exchange repaint
    // (`duelPairs` → `onStrengthChange` → `repaintCardStrength`) then carries it
    // down to the recorded final value at the exchange that lands the damage.
    // The value is the record's own (`ArenaRowCard.strength`, from the step's
    // members), never invented, so the truthful-display invariant holds. Under
    // reduced motion `repaintCardStrength` no-ops and the settled repaint's
    // recorded final value stands — the snap path (AC3).
    for (const stagedCard of stagedCards) {
      this.renderer.repaintCardStrength(
        stagedCard.card.cardId,
        stagedCard.side,
        stagedCard.slotIndex,
        stagedCard.card.strength,
      );
    }

    // Resting-position capture (RISE-0MXC9YP6L0019ZAL): capture each staged
    // card's pre-lift `x`/`y` — the settled fanned resting position the renderer
    // painted — so a survivor's return lands on its own member of the fan
    // rather than the slot centre. Keyed by side and card id, so a conveyor
    // shift cannot carry a stale slot index; the map lives for this step only,
    // so a later stage re-captures afresh. A removed card never reaches
    // `returns`, and a card with no captured pose keeps the slot/seat fallback.
    // Presentation only: no rules state is read or written.
    const restingPositions = new Map<string, { readonly x: number; readonly y: number }>();
    const lifts = stagedCards.map((stagedCard) => {
      const from = { x: stagedCard.sprite.x, y: stagedCard.sprite.y };
      restingPositions.set(`${stagedCard.side}:${stagedCard.card.cardId}`, from);
      return {
        target: stagedCard.sprite as unknown as RisingCardTarget,
        from,
        to: { x: stagedCard.card.seat.x, y: stagedCard.card.seat.y },
      };
    });

    this.animator.stageReveal({
      revealBackdrop: (settled) => this.renderer.revealArenaBackdrop(settled),
      lifts,
      onComplete: () => {
        // The both-card award the legacy beat carried still pops on the stage
        // (AC5): the arena changes the choreography, not the feedback.
        if (step.outcome !== 'tie' && step.ownStrengthVp > 0 && slotCentre) {
          this.animator.popVp(step.ownStrengthVp, step.outcome, {
            x: slotCentre.x,
            y: slotCentre.y - RISING_BOARD_CARD_OFFSET,
          });
        }

        const sequence = arenaDuelSequence(rows, step);

        this.animator.duelPairs({
          sequence,
          resolvePair: (pair) => {
            const attacker = staged.get(`${pair.attackerSide}:${pair.attackerCardId}`);
            const defender = staged.get(`${pair.defenderSide}:${pair.defenderCardId}`);
            if (!attacker || !defender) return undefined;
            return {
              attacker: {
                cardId: pair.attackerCardId,
                side: attacker.side,
                slotIndex: attacker.slotIndex,
                sprite: attacker.sprite as unknown as RisingCardTarget,
                displayedStrength: attacker.card.strength,
              },
              defender: {
                cardId: pair.defenderCardId,
                side: defender.side,
                slotIndex: defender.slotIndex,
                sprite: defender.sprite as unknown as RisingCardTarget,
                displayedStrength: defender.card.strength,
              },
            };
          },
          resolveStraggler: (straggler) => {
            const stagedStraggler = staged.get(`${straggler.side}:${straggler.cardId}`);
            return stagedStraggler?.sprite as unknown as RisingCardTarget | undefined;
          },
          // The support attack beat strikes where the record left the foe
          // (RISE-0MXUB0V7M0068KB9 AC1): the left-most standing card on the
          // opposite row. A card a pair already defeated has left the stage
          // by the time the beats play, so it is not a valid target —
          // everything else still stands (removed stragglers exit only
          // after the beats). With no standing card the beat falls back to
          // the opposite row's anchor, so every participant still attacks.
          resolveSupportTarget: (straggler) => {
            const otherSide: BoardSide =
              straggler.side === 'player' ? 'adversary' : 'player';
            const defeated = new Set<string>();
            for (const pair of sequence.pairs) {
              if (pair.attackerFinalStrength <= 0) {
                defeated.add(`${pair.attackerSide}:${pair.attackerCardId}`);
              }
              if (pair.defenderFinalStrength <= 0) {
                defeated.add(`${pair.defenderSide}:${pair.defenderCardId}`);
              }
            }
            for (const card of rows[otherSide]) {
              if (defeated.has(`${card.side}:${card.cardId}`)) continue;
              const entry = staged.get(`${card.side}:${card.cardId}`);
              if (entry) {
                return { x: entry.sprite.x, y: entry.sprite.y };
              }
            }
            return undefined;
          },
          onStrengthChange: (cardId, side, slotIndex, strength) => {
            this.renderer.repaintCardStrength(cardId, side, slotIndex, strength);
          },
          onRemove: (cardId, side) => {
            // Static path only (reduced motion): the loser leaves without a
            // crumble, exactly as the settled repaint would show it.
            const entry = staged.get(`${side}:${cardId}`);
            (entry?.sprite as unknown as { setVisible?: (value: boolean) => void })
              ?.setVisible?.(false);
          },
          onComplete: () => {
            // The stage clears: the backdrop fades out while the survivors fly
            // home to their timeline slots. A card the record removed never
            // returns (AC4/child AC3).
            const returns = stagedCards
              .filter((entry) => !entry.card.removed)
              .map((entry) => {
                const slot = boardSlots[entry.card.slotIndex];
                const resting = restingPositions.get(`${entry.side}:${entry.card.cardId}`);
                const to = resting ?? (slot
                  ? {
                      x: slot.x,
                      y: slot.y
                        + (entry.side === 'player'
                          ? RISING_BOARD_CARD_OFFSET
                          : -RISING_BOARD_CARD_OFFSET),
                    }
                  : { x: entry.card.seat.x, y: entry.card.seat.y });
                return {
                  target: entry.sprite as unknown as RisingCardTarget,
                  from: { x: entry.card.seat.x, y: entry.card.seat.y },
                  to,
                  depth: 0,
                };
              });
            this.animator.stageClear({
              hideBackdrop: (settled) => this.renderer.hideArenaBackdrop(settled),
              returns,
              onComplete: () => {
                // The arena's tail: the disposed
                // losers leave for their piles on the arena's last beat, every
                // removed card the arena did **not** stage leaves with the
                // shared crumble, and the stand-in sprites the arena created
                // leave with the stage.
                //
                // The staged cards' removals are already presented by
                // `duelPairs` (a paired defender crumbles; a removed straggler
                // crumbles through the straggler pass), so they are excluded
                // from the exit beat. The all-participant rows
                // (RISE-0MXUB0ULW007RC7A) stage every participant — including a
                // swept supporter — so the exit beat now only owns a removed
                // card the rows could not seat (a record it has no participant
                // for), which would otherwise blink
                // away when the settled repaint lands
                // (RISE-0MWOW7KL1003UFAW AC2/AC3, arena tail RISE-0MWR0QCV9000UWOC).
                this.flyDisposalFlights(disposalFlights);
                this.fadeFlightlessRemovedCards(
                  step,
                  disposalFlights,
                  stagedCards.map((stagedCard) => stagedCard.card.cardId),
                );
                for (const ghost of ghosts) ghost.destroy?.();
                // The arena tail has fully settled: hand the last step's gate
                // release to the sequencer (RISE-0MXAV59A5008X14P).
                onArenaSettled?.();
              },
            });
          },
        });
      },
    });
    return true;
  }

  /**
   * Resolve a **decided** step's duel geometry from the settled board
   * (RISE-0MWC4CA23006YAD7, parent AC8).
   *
   * The attacker — the winning side's live board sprite — is resolved against
   * the **settled** board by card id, so a winner a later shift moved or
   * removed contributes no travel while its indication and VP award still
   * present; the strike point is the loser's side of the slot centre. The
   * full fight beat and the reduced-motion audio snap both derive from this
   * one record, so the two presentational paths can never read the board
   * differently.
   *
   * Presentation only — the caller has already branched on a non-tie outcome.
   */
  private resolveStepWinnerGeometry(
    step: ImmediateFaceOffStep & { readonly outcome: 'player' | 'adversary' },
    settled: RisingState,
    slotCentre: { x: number; y: number } | undefined,
  ): {
    readonly winner: BoardSide;
    readonly attacker: (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined;
    readonly target: { x: number; y: number } | undefined;
  } {
    const winner: BoardSide = step.outcome;
    const loser: BoardSide = winner === 'player' ? 'adversary' : 'player';
    const winnerId = winner === 'player' ? step.playerId : step.adversaryId;
    const winnerSlot = settled.board.findIndex((_slot, index) =>
      winner === 'player'
        ? topOfStack(settled.board, index, 'player')?.spiritId === winnerId
        : topOfStack(settled.board, index, 'adversary')?.adversaryId === winnerId,
    );
    // Resolve the winning **figure** by id, never bare `findBoardCard`: a
    // slot-bound moment is now the fan's top card (RISE-0MX2DW63R0026YEP), so
    // the slot's top face may be the moment rather than the fighting figure.
    const attacker =
      winnerSlot >= 0
        ? (typeof this.renderer.findBoardCardAtSlot === 'function'
            ? this.renderer.findBoardCardAtSlot(winner, winnerId)?.sprite
            : undefined) ?? this.renderer.findBoardCard(winner, winnerSlot)
        : undefined;
    const target = slotCentre
      ? {
          x: slotCentre.x,
          y: slotCentre.y + (loser === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
        }
      : undefined;
    return { winner, attacker, target };
  }

  /**
   * Capture each step's `discard`-destination losers **before** the settled
   * repaint removes them (`instantFaceOff`, RISE-0MW3MIV5U0031FK9 AC1).
   *
   * The settled board is painted before any cascade beat runs, so a disposed
   * card's sprite is already gone by the time its step presents — the capture
   * has to happen first, which is why this runs immediately after the cascade
   * resolves and before `undoRedo.execute` / `setState(cascade.next)` +
   * `refresh`. Each card is detached by **id** (`detachBoardCardById`), so the
   * repaint cannot destroy it and a losing stack's every member keeps its own
   * face, and the detached sprite is remembered with the position it fought
   * on, which is where its flight starts (a step that fought after a timeline
   * shift is repositioned to its fought slot cell — see {@link captureDisposal}).
   *
   * Only `discard`-destination disposals are captured, and only for a
   * **decided** step: a tied step has no loser and keeps its
   * mutual-destruction beat, and the `instantFaceOff` winner's deck-bottom move
   * is not a discard (AC5). Under reduced motion nothing is captured and
   * nothing flies — the settled repaint carries the disposal, exactly as it did
   * before the flight existed (AC5).
   *
   * The card a side has **just played** is captured before the shared
   * sequencer paints the pre-resolution pairing, so it has no tracked board
   * sprite yet (a contested placement's flight starts from the hand, never from
   * the board), and a played card that is itself disposed falls back to a
   * disposable copy at the slot cell it fought on
   * (`createDisposalFlightGhost`) — the flight still starts where the battle
   * happened, never at the pile. A card with neither a sprite nor loaded
   * content is simply not captured: it degrades to the settled repaint, never
   * to a stuck pile or a hung gate (AC7).
   *
   * The owning pile is held for each side that will receive a flight, so its
   * pending top card only appears once the last card lands (the direct
   * discard's idiom).
   */
  private captureDisposalFlights(
    cascade: ProgressiveCascade,
  ): Map<number, readonly CapturedDisposal[]> {
    const captures = new Map<number, readonly CapturedDisposal[]>();
    if (this.animator.reducedMotion) return captures;
    const receiving = new Set<BoardSide>();
    const slots = this.renderer.boardSlots();
    cascade.resolution.steps.forEach((step, index) => {
      if (step.outcome === 'tie') return;
      const flights: CapturedDisposal[] = [];
      for (const disposal of step.disposals) {
        if (disposal.destination !== 'discard') continue;
        // A step after the first always fought after a timeline shift (the
        // cascade only advances by shifting): the loser's sprite still sits at
        // its pre-shift slot when the capture runs, so the flight must start
        // from the slot it fought on, never from that original slot (AC9/AC1).
        // The card's **effective** strength (its step member's strength) rides
        // along so a ghost the capture has to create paints the truthful badge
        // (RISE-0MWJNHO9O000C8C1 AC3).
        const members = disposal.side === 'player' ? step.playerMembers : step.adversaryMembers;
        const displayedStrength = members.find(
          (member) => member.cardId === disposal.cardId,
        )?.strength;
        const flight = this.captureDisposal(
          disposal,
          step.slotIndex,
          slots,
          index > 0,
          displayedStrength,
        );
        if (!flight) continue;
        flights.push(flight);
        receiving.add(disposal.side);
      }
      if (flights.length > 0) captures.set(index, flights);
    });
    // Hold before the settled repaint paints the new top card, so the card
    // reads as off the pile until it lands.
    for (const side of receiving) {
      this.renderer.holdDiscardPile(side);
    }
    return captures;
  }

  /**
   * Resolve one disposal's flying sprite and its captured start position
   * (RISE-0MW3MIV5U0031FK9 AC1/AC7; fought-position refinement following the
   * duel choreography, RISE-0MWC4CAAE004KRTI AC9/AC1).
   *
   * An already-painted board card is detached by id, so it keeps its own
   * sprite, fan position and face; the card a side just played has no board
   * sprite yet — the capture runs before the interim pairing repaint, and a
   * contested placement's flight starts from the hand, never the board — so it
   * gets a disposable copy at its slot cell instead (RISE-0MWMCVM1E005MS54).
   * `undefined` means neither was available — the degraded path, where the
   * settled repaint carries the card.
   *
   * The captured start position is the slot cell the card **fought on**
   * (`slotIndex`): on the first step the detached sprite already stands there,
   * so its own position (fan offset included) is kept; on a post-shift step
   * (`foughtAfterShift`) the sprite is still standing at its pre-shift slot
   * when the capture runs, so it is repositioned to the fought cell and the
   * flight starts there — never from the original slot (AC9/AC1).
   */
  private captureDisposal(
    disposal: CardDisposal,
    slotIndex: number,
    slots: readonly { x: number; y: number }[],
    foughtAfterShift: boolean,
    displayedStrength?: number,
  ): CapturedDisposal | undefined {
    const slotCentre = slots[slotIndex];
    if (!slotCentre) return undefined;
    // The slot cell the card fought on, offset to its side of the cell — the
    // fight's own geometry, used for every post-shift step and as the ghost
    // fallback's start point below.
    const fought = {
      x: slotCentre.x,
      y: slotCentre.y
        + (disposal.side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
    };
    const detached = this.renderer.detachBoardCardById(disposal.side, disposal.cardId);
    if (detached) {
      // On the first step the sprite's position **is** where the card fought
      // (its own board slot and fan offset), so the flight starts there
      // untouched. A post-shift step is different: the sprite still stands at
      // its pre-shift slot while the settled repaint has not run, so the card
      // is repositioned to the slot cell it fought on and the flight starts
      // there (AC9/AC1: "not from the original slot or the hand").
      if (foughtAfterShift) {
        detached.setPosition(fought.x, fought.y);
      }
      return {
        side: disposal.side,
        cardId: disposal.cardId,
        target: detached as unknown as RisingCardTarget,
        source: foughtAfterShift ? fought : { x: detached.x, y: detached.y },
      };
    }
    const ghost = this.renderer.createDisposalFlightGhost(
      disposal.side,
      disposal.cardId,
      fought,
      displayedStrength,
    );
    if (!ghost) return undefined;
    return {
      side: disposal.side,
      cardId: disposal.cardId,
      target: ghost as unknown as RisingCardTarget,
      source: fought,
    };
  }

  /**
   * Fly one step's captured disposals to their **owner's** discard pile centre
   * on that step's beat (`instantFaceOff`, RISE-0MW3MIV5U0031FK9 AC2/AC6).
   *
   * Each flight reuses the animator's `discardToPile` beat — the shared
   * `discardCard` destination path, the flight depth above the board, and
   * `destroyAfter: true` because the board card is gone from the settled state
   * — so the disposal is one motion, one sound, one idiom with the direct
   * discard. The destination comes from the layout document
   * (`layout.discard.center` / `layout.adversaryDiscard.center`), never from a
   * hardcoded pixel position.
   *
   * The beat is **only** the duration the animator already declares
   * ({@link RISING_DISCARD_FLIGHT_DURATION}, which `pairBeatFits` asserts fits
   * one per-slot interval), started on the step's existing beat, so the cascade
   * cadence and the gate release are unchanged (AC3/AC10). On landing the
   * side's pile is released once its last flight has arrived; a transport that
   * returns no landing handle (an animator stub, an older animator) settles on
   * the exported flight window instead, so the pile can never stay held.
   */
  private flyDisposalFlights(flights: readonly CapturedDisposal[]): void {
    if (flights.length === 0) return;
    const layout = this.renderer.getLayout();
    for (const flight of flights) {
      const zone = flight.side === 'player' ? layout.discard : layout.adversaryDiscard;
      const handle = this.animator.discardToPile({
        target: flight.target,
        source: flight.source,
        destination: { x: zone.center.x, y: zone.center.y },
        depth: RISING_DISCARD_FLIGHT_DEPTH,
        destroyAfter: true,
      });      this.pendingDisposalLandings.set(
        flight.side,
        (this.pendingDisposalLandings.get(flight.side) ?? 0) + 1,
      );
      const landing = handle?.landing;
      if (landing && typeof landing.then === 'function') {
        void landing.then(
          () => this.settleDisposalLanding(flight.side),
          () => this.settleDisposalLanding(flight.side),
        );
      } else {
        this.scheduleResolutionBeat(RISING_DISCARD_FLIGHT_DURATION, () => {
          this.settleDisposalLanding(flight.side);
        });
      }
    }
  }

  /**
   * Count one disposal flight home and release its pile when the side's last
   * card has landed (`instantFaceOff`, RISE-0MW3MIV5U0031FK9 AC7).
   *
   * A side can lose several cards across a cascade's steps, so the pile is only
   * released once every flight to it has arrived — releasing early would swap
   * the pile's top face while another of its cards is still travelling. A
   * landing that arrives after the gate-release safety net already released the
   * side is ignored, so an interrupted or duplicated flight never repaints the
   * pile twice (AC7).
   */
  private settleDisposalLanding(side: BoardSide): void {
    const outstanding = this.pendingDisposalLandings.get(side);
    if (outstanding === undefined) return;
    if (outstanding > 1) {
      this.pendingDisposalLandings.set(side, outstanding - 1);
      return;
    }
    this.pendingDisposalLandings.delete(side);
    this.renderer.releaseDiscardPile(side);
    this.flushPendingGateRelease();
  }

  /**
   * Run a gate release that was deferred until the last disposal flight landed
   * (RISE-0MXAV59A5008X14P). Idempotent: the pending release is consumed once,
   * and only once every held pile has settled.
   */
  private flushPendingGateRelease(): void {
    if (this.pendingDisposalLandings.size > 0) return;
    const release = this.pendingGateRelease;
    this.pendingGateRelease = null;
    release?.();
  }

  /**
   * Release the held resolution gate exactly once: clear the face-off
   * indications, flush any pending disposal piles, run the deferred
   * continuation and notify the release hook, then open the gate.
   *
   * Idempotent: a gate that is not held is left untouched, so a duplicate or
   * spurious release can never fire the hook twice or cut a live flight/beat
   * short. Shared by every exit of a held sequence — the stepped cascade's
   * arena tail, the zero-step cascade and the confirmation cancel/reject path
   * (RISE-0MY6734P7003EDQV).
   */
  private releaseResolutionGate(): void {
    if (!this.resolutionSequenceActive) return;
    this.pendingGateRelease = null;
    this.renderer.clearFaceOffIndications?.();
    // Safety net: a pile held for a disposal flight is released at the latest
    // by the gate release, so an interrupted flight can never strand a
    // pending top card on the pile (AC7).
    for (const side of [...this.pendingDisposalLandings.keys()]) {
      this.pendingDisposalLandings.delete(side);
      this.renderer.releaseDiscardPile(side);
    }
    this.resolutionSequenceActive = false;
    const continuation = this.pendingResolutionContinuation;
    this.pendingResolutionContinuation = null;
    continuation?.();
    this.onResolutionSequenceReleased?.();
  }

  /**
   * Slide every surviving board card towards the present after a slot-0 shift
   * (AC1). The travel is distance-agnostic: each card moves from its pre-shift
   * slot to its compacted post-shift slot, however many slots the leading gap
   * closed.
   *
   * The settled board was already repainted, so each surviving card's sprite
   * sits at its post-shift slot; its pre-cascade slot comes from the state the
   * cascade started from, which is where the slide starts. Cards that did not
   * move (including the newly placed one when its slot was untouched by the
   * shift) are left resting.
   *
   * A surviving **stack** slides as one unit: every member's own sprite is
   * located by its card id, so the whole fan travels together instead of only
   * its top card moving and the covered members jumping
   * (RISE-0MVSRUEZ0009O4QG, parent AC5).
   */
  private slideTimelineShift(
    beforeCascade: RisingState,
    settled: RisingState,
    onComplete?: () => void,
  ): void {
    this.animator.shiftTimelineCards(
      this.collectSlotSlideMoves(beforeCascade, settled),
      onComplete,
    );
  }

  /**
   * Slide a moved player stack from its source slot to its adjacent target
   * slot (RISE-0MWJNMYZ4002CK5V).
   *
   * Reuses the conveyor's slot-to-slot move collector, but presents it through
   * {@link TheRisingAnimator.slideStackMove} so the reposition animates under
   * every progression mechanic (it is a player action, not a mechanic-gated
   * conveyor shift). Every member of the fan travels together, so a multi-card
   * stack moves as one unit.
   */
  private slideBoardStackMove(
    before: RisingState,
    settled: RisingState,
    onComplete?: () => void,
    dropOrigin?: StackDropOrigin,
  ): void {
    this.animator.slideStackMove(
      this.collectSlotSlideMoves(before, settled, dropOrigin),
      onComplete,
    );
  }

  /**
   * Collect the slot-to-slot slide for every card whose slot changed between
   * `before` and `settled`.
   *
   * Shared by the conveyor shift and the player stack move: both repaint the
   * board first, so each live sprite already rests at its **post**-move fan
   * position and its pre-move position is that position less the slot-to-slot
   * delta — which keeps a fanned member's own horizontal offset intact. A
   * member that did not move (including a card the shift left in place) yields
   * no move.
   *
   * A **drag-originated** stack move supplies its drop origin: the held member
   * was visually at the pointer's release position, not at the source slot's
   * fan position, so its slide starts from the drop point instead of leaping
   * back to the source slot and then sliding (RISE-0MY6442S0002MTIK). The
   * conveyor shift never passes one and keeps its slot-derived origins.
   */
  private collectSlotSlideMoves(
    before: RisingState,
    settled: RisingState,
    dropOrigin?: StackDropOrigin,
  ): TimelineShiftCardMove[] {
    const oldSlots = new Map<string, number>();
    before.board.forEach((_slot, index) => {
      for (const member of stackMembers(before.board, index, 'player')) {
        oldSlots.set(`player:${member.spiritId}`, index);
      }
      for (const member of stackMembers(before.board, index, 'adversary')) {
        oldSlots.set(`adversary:${member.adversaryId}`, index);
      }
    });
    const slotCentres = this.renderer.boardSlots();
    const moves: TimelineShiftCardMove[] = [];
    settled.board.forEach((_slot, index) => {
      const entries: Array<{ side: BoardSide; id: string }> = [];
      for (const member of stackMembers(settled.board, index, 'player')) {
        entries.push({ side: 'player', id: member.spiritId });
      }
      for (const member of stackMembers(settled.board, index, 'adversary')) {
        entries.push({ side: 'adversary', id: member.adversaryId });
      }
      for (const entry of entries) {
        const oldSlot = oldSlots.get(`${entry.side}:${entry.id}`);
        if (oldSlot === undefined || oldSlot === index) continue;
        // Locate the member's **own** sprite: a stacked side's fan has one
        // sprite per card, so a slot lookup would slide only the top card.
        const sprite = this.renderer.findBoardCardAtSlot(entry.side, entry.id)?.sprite;
        const from = slotCentres[oldSlot];
        const to = slotCentres[index];
        if (!sprite || !from || !to) continue;
        // The sprite already rests at its post-move fan position, so its
        // pre-move position is that position less the slot-to-slot delta —
        // unless this is the member a drag held, which was released at the
        // pointer's drop position.
        const heldByDrag =
          dropOrigin?.cardId === entry.id && entry.side === 'player';
        moves.push({
          target: sprite as unknown as RisingCardTarget,
          from: heldByDrag
            ? { x: dropOrigin.point.x, y: dropOrigin.point.y }
            : { x: sprite.x - (to.x - from.x), y: sprite.y - (to.y - from.y) },
          to: { x: sprite.x, y: sprite.y },
        });
      }
    });
    return moves;
  }

  /**
   * Record and present the end of an immediate face-off match (AC1).
   *
   * Reuses the existing game-over/transcript surface: the `game-end` event and
   * the finalized result are recorded (synchronously, so the transcript can
   * never lose the ending), the win/loss sting plays and `onGameEnd` raises the
   * modal (whose copy comes from {@link risingEndStateCopy}). The sting reads
   * the **composed match outcome** ({@link evaluateMatchOutcome}), the same
   * outcome the game-over dialog, the `game-end` event and the transcript
   * read, so every surface grades the match identically. That outcome is the
   * unchanged VP rule for `instantFaceOff` and for `progressiveFaceOff` (most
   * victory points wins, and a **level VP standing** is a player win — the
   * match rule, distinct from a **drawn duel**, which destroys both tied cards
   * and scores nobody, RISE-0MVRMID1B0098HAY), composed with the timeline
   * victory: under the build-time flag a side holding every slot wins
   * regardless of the VP balance and is graded decisively, never as a tie
   * (RISE-0MW2AYWD3002KEV6).
   */
  private finishProgressiveGame(state: RisingState): void {
    // Record and emit through the shared helper: the progressive path reaches
    // game end without any board-end resolution, so this is its only
    // `game-end` emission point.
    this.eventLog.gameEnd(state);
    this.transcript?.finalize(this.transcript.buildResult(state));
    const outcome = evaluateMatchOutcome(state);
    this.animator.playGameResult(outcome.winner === 'player' ? 'won' : 'lost');
    this.onGameEnd?.(state);
  }

  /**
   * Run one adversary round under the immediate face-off mechanics (`AC6`
   * support, both flags).
   *
   * The adversary plays through the same deterministic policy; when its
   * placement contests a slot the immediate cascade resolves and presents
   * through the **one** shared contested-placement sequencer both initiators
   * drive ({@link presentContestedPlacement}), so its beats cannot drift from
   * the player's — under `instantFaceOff` its round's disposals
   * fold into `adversaryDiscard` / `adversaryDeck` and transcribe like the
   * player's. A draw only settles the round and re-evaluates the end
   * condition; a discard does the same, but presents the discarded card flying
   * from its captured hand position to the adversary discard pile — face-down
   * and revealed on landing — and defers that settle to the landing
   * (RISE-0MW3MIO0F003BLPL AC1–AC4). This is the **only** adversary round path,
   * so the placement flight here serves every adversary placement
   * (RISE-0MVN2IDVL002NA9C AC3).
   */
  private startProgressiveAdversaryTurn(): AdversaryRoundResult {
    const before = this.getState();
    const state = this.settleProgressivePhase(before);
    if (state !== before) this.applyState(state);
    const result = playAdversaryRound(state);
    if (!result.result.legal) {
      return result;
    }
    if (result.play.adversaryId !== null && result.play.slotIndex !== null) {
      // Capture the hand position *before* the repaint, then present the
      // placement flight once the new state (and any cascade fold) is painted
      // (RISE-0MVN2IDVL002NA9C AC1).
      const adversaryId = result.play.adversaryId;
      const slotIndex = result.play.slotIndex;
      const source = this.captureAdversaryPlacementSource(adversaryId);
      const cascade = this.resolveProgressiveCascade(
        result.state,
        { side: 'adversary', slotIndex },
        'adversary-play',
      );
      // Capture every `discard`-destination loser **before** the pairing and
      // settled repaints below remove it from the board (AC1).
      const disposalFlights = this.captureDisposalFlights(cascade);
      const continueCascade = (): void => {
        if (cascade.over) {
          this.finishProgressiveGame(cascade.next);
          return;
        }
        this.onRoundCompleted?.(cascade.next);
      };
      if (cascade.resolution.steps.length === 0) {
        // Empty-slot placement: the settled board is the board the player just
        // saw the card arrive on, so paint it first, then fly the card
        // fire-and-forget and hand the round on immediately (unchanged,
        // RISE-0MVN2IDVL002NA9C).
        const sweep = momentSweptByPlacement(state, slotIndex, 'adversary');
        if (sweep) {
          this.recordMomentSweep(sweep, result.state.turn);
          this.renderer.holdDiscardPile?.(sweep.side);
        }
        this.applyState(cascade.next);
        this.animateAdversaryPlacement(adversaryId, slotIndex, source);
        this.recordAdversaryRound(result);
        if (sweep) this.presentMomentSweep(sweep);
        this.presentProgressiveCascade(result.state, cascade, disposalFlights, continueCascade);
      } else {
        // Contested placement: the **same** shared sequencer the player's
        // contested play drives (RISE-0MWMRBSHP003UMNO, parent AC4), so no beat
        // ordering lives here. The side supplies its placement motion — the
        // in-hand turn-over then the face-up slide, whose reveal-in-hand
        // prelude is a property of the hidden hand, not a sequencing fork — and
        // settles the round through `applyState` (no undo command on this
        // side).
        this.presentContestedPlacement({
          placed: result.state,
          cascade,
          disposalFlights,
          settle: () => this.applyState(cascade.next),
          onContinue: continueCascade,
          presentPlacement: (onLanding) =>
            this.animateAdversaryPlacement(adversaryId, slotIndex, source, onLanding),
        });
        this.recordAdversaryRound(result, cascade.next);
      }
      this.recordProgressiveTranscript(state.turn, result.state, cascade, 'adversary-play');
      return { ...result, state: cascade.next };
    }
    // A discard: capture the card's hand position **before** the repaint, fly
    // it to the adversary discard pile behind a presentation-active guard, and
    // defer the round hand-off (the end-check/game-over handoff and
    // `onRoundCompleted`) to the landing (RISE-0MW3MIO0F003BLPL AC1–AC4). The
    // draw and place branches below are untouched (AC5).
    const discardedId = result.decision === 'discard'
      ? result.discard?.discarded ?? null
      : null;
    if (discardedId !== null) {
      const adversary = this.adversaryById.get(discardedId);
      const source = this.captureAdversaryPlacementSource(discardedId);
      // The state change advances the pile's count instantly; hold its
      // pre-discard top so the card reads as off the pile until it lands.
      this.renderer.holdDiscardPile('adversary');
      // The discard's commit application is transient (the round has not
      // settled yet), so its settle notification is deferred to the landing —
      // one autosave/one `state-settled` per discard, exactly as before.
      this.deferSettleNotification = true;
      try {
        this.applyState(result.state);
      } finally {
        this.deferSettleNotification = false;
      }
      this.recordAdversaryRound(result);
      this.discardPresentationActive = true;
      const onLanding = (): void => {
        this.renderer.releaseDiscardPile('adversary');
        this.discardPresentationActive = false;
        // A discard cannot resolve a contest, so the round simply settles and
        // the end condition is re-evaluated — now that the card has landed.
        const checked = this.applyProgressiveEndCheck(result.state);
        this.applyState(checked.state);
        if (checked.over) {
          this.finishProgressiveGame(checked.state);
          return;
        }
        this.onRoundCompleted?.(checked.state);
      };
      if (adversary) {
        this.animateAdversaryDiscard(adversary, source, onLanding);
      } else {
        // No content for the discarded id (a partially loaded roster): settle
        // on the commit tick rather than hold the pile for a flight that can
        // never present the card.
        onLanding();
      }
      return { ...result, state: result.state };
    }
    // A retire: capture the retired stack's board sprites **before** the
    // repaint removes them, fly the whole stack from its slot to the adversary
    // discard pile behind the same presentation gate the hand discard uses, and
    // defer the round hand-off to the **last** landing (one autosave, one
    // `state-settled`, one round boundary — RISE-0MWKLL48T000UUOO AC4). The
    // draw and place branches above and below are untouched.
    const retireResult = result.decision === 'retire' ? result.retire : null;
    if (retireResult !== null && retireResult.retired.length > 0) {
      const flights = this.captureRetiredAdversaryCards(
        retireResult.retired,
        retireResult.slotIndex,
      );
      // The state change advances the pile's count instantly; hold its
      // pre-retire top so the cards read as off the pile until they land.
      this.renderer.holdDiscardPile('adversary');
      // The retire's commit application is transient (the round has not settled
      // yet), so its settle notification is deferred to the landing — one
      // autosave/one `state-settled` per retire, exactly like a discard.
      this.deferSettleNotification = true;
      try {
        this.applyState(retireResult.state);
      } finally {
        this.deferSettleNotification = false;
      }
      this.recordAdversaryRound(result);
      this.discardPresentationActive = true;
      const onLanding = (): void => {
        this.renderer.releaseDiscardPile('adversary');
        this.discardPresentationActive = false;
        // A retire cannot resolve a contest, so the round simply settles and
        // the end condition is re-evaluated — now that the cards have landed.
        const checked = this.applyProgressiveEndCheck(retireResult.state);
        this.applyState(checked.state);
        if (checked.over) {
          this.finishProgressiveGame(checked.state);
          return;
        }
        this.onRoundCompleted?.(checked.state);
      };
      this.animateAdversaryRetire(flights, onLanding);
      return { ...result, state: retireResult.state };
    }
    // A moment: the chooser surfaced the play, so apply the
    // `adversary-play-moment` transition, present the target and settle the
    // round — never dropping the decision silently (RISE-0MWR1A414003RSF3 AC5).
    const momentChoice = result.decision === 'moment' ? result.moment : null;
    if (momentChoice !== null) {
      return this.presentAdversaryMomentRound(state, result, momentChoice);
    }
    const checked = this.applyProgressiveEndCheck(result.state);
    this.applyState(checked.state);
    this.recordAdversaryRound(result);
    this.animateAdversaryDraw(result);
    if (checked.over) {
      this.finishProgressiveGame(checked.state);
    } else {
      this.onRoundCompleted?.(checked.state);
    }
    return { ...result, state: checked.state };
  }

  /**
   * Present the adversary's moment round (RISE-0MWR1A414003RSF3 AC5).
   *
   * The chooser ({@link adversaryChooseMoment}) has surfaced which moment lands
   * on which slot; this seam applies the `adversary-play-moment` transition,
   * records and presents the play (the target slot and the signed value it
   * changed), then settles the round through the shared end check — the same
   * settle every other adversary decision uses. A defensive disagreement between
   * chooser and transition settles the round with the rules reason rather than
   * stranding the turn.
   */
  private presentAdversaryMomentRound(
    state: RisingState,
    result: AdversaryRoundResult,
    moment: MomentPlayScore,
  ): AdversaryRoundResult {
    const played = transition(result.state, {
      type: 'adversary-play-moment',
      momentId: moment.momentId,
      slotIndex: moment.slotIndex,
    });
    if (!played.result.legal) {
      this.animator.rejectPlacement(null, played.result.reason);
      const fallback = this.applyProgressiveEndCheck(result.state);
      this.applyState(fallback.state);
      this.recordAdversaryRound(result);
      if (fallback.over) this.finishProgressiveGame(fallback.state);
      else this.onRoundCompleted?.(fallback.state);
      return { ...result, state: fallback.state };
    }
    const card = findMomentById(moment.momentId);
    this.eventLog.momentPlayed(
      state.turn,
      'adversary',
      moment.momentId,
      card?.title ?? moment.momentId,
      moment.slotIndex,
      card === undefined ? 0 : momentSignedValueForCard(card, card.side),
    );
    // Capture the adversary hand source **before** the repaint removes the
    // moment from the adversary hand (the shared hand-source capture idiom,
    // RISE-0MY6NIPGX0072ZSP), so the flight starts where the player just saw
    // the card.
    const source = this.captureAdversaryPlacementSource(moment.momentId);
    const checked = this.applyProgressiveEndCheck(played.state);
    this.applyState(checked.state);
    this.recordAdversaryRound(result, checked.state);
    // Present the flight on the freshly painted board sprite — fire-and-forget,
    // on the same named entry point and rhythm as the player's side; the rules
    // state has already settled above and never waits on the tween.
    this.presentAdversaryMomentFlight(moment.momentId, moment.slotIndex, source);
    if (checked.over) {
      this.finishProgressiveGame(checked.state);
    } else {
      this.onRoundCompleted?.(checked.state);
    }
    return { ...result, state: checked.state };
  }

  /**
   * Fly the adversary's played moment from its captured hand source onto its
   * target figure (RISE-0MY6NIPGX0072ZSP).
   *
   * The same named moment-flight entry point the player's side uses
   * (the animator's `placeMomentOnBoard`, `placeOnBoard` underneath), so both
   * sides land with one rhythm and one sound. Runs **after** `applyState`, so
   * it animates the freshly painted board sprite (never a stale one). Located
   * by moment id first (an immediate cascade can shift the timeline between
   * the decision and the presentation), falling back to the slot's top card.
   *
   * @returns whether a flight was started; `false` when neither lookup finds a
   *          sprite, so the settled repaint stands alone instead of waiting on
   *          a flight that never happens.
   */
  private presentAdversaryMomentFlight(
    momentId: string,
    slotIndex: number,
    source: { x: number; y: number },
  ): boolean {
    const located = this.renderer.findBoardCardAtSlot('adversary', momentId)?.sprite
      ?? this.renderer.findBoardCard('adversary', slotIndex);
    if (!located) return false;
    const destination = { x: located.x, y: located.y };
    located.x = source.x;
    located.y = source.y;
    this.animator.placeMomentOnBoard({
      target: located as unknown as Phaser.GameObjects.Container,
      destination,
    });
    return true;
  }

  // ── Undo / redo ──────────────────────────────────────────

  /**
   * Undo the most recent play. Returns false when nothing to undo.
   *
   * The `undo` engine event carries the reversed action's description; the
   * restored state deliberately re-emits **none** of the action's events and
   * no round boundary (`historyReplay`), so a log read top-to-bottom still ends
   * in the state the player sees.
   */
  undo(): boolean {
    if (this.resolutionSequenceActive) return false;
    if (this.discardPresentationActive) return false;
    if (this.retirePresentationActive) return false;
    if (!this.undoRedo.canUndo()) return false;
    this.historyReplay = true;
    let command: { description?: string } | undefined;
    try {
      command = this.undoRedo.undo();
    } finally {
      this.historyReplay = false;
    }
    this.clearSelection();
    this.eventLog.undone(command?.description);
    return true;
  }

  /** Redo the most recently undone play. Returns false when empty. */
  redo(): boolean {
    if (this.resolutionSequenceActive) return false;
    if (this.discardPresentationActive) return false;
    if (this.retirePresentationActive) return false;
    if (!this.undoRedo.canRedo()) return false;
    this.historyReplay = true;
    let command: { description?: string } | undefined;
    try {
      command = this.undoRedo.redo();
    } finally {
      this.historyReplay = false;
    }
    this.eventLog.redone(command?.description);
    return true;
  }

  // ── Context-menu action dispatch (RISE-0MWO84FJP0019WPR) ──

  /**
   * Dispatch the menu's *Play to slot N* action for a hand card.
   *
   * A thin wrapper over {@link handleHandDrop} — the seam the play **drag**
   * already commits through — so the menu applies exactly the gesture's
   * transition, contest cascade, transcript entry, one undo step, flight and
   * settle (parent AC3). The menu model already omits an illegal slot, but the
   * dispatch re-runs the live seam, so a slot that changed between paint and
   * choice is refused with the rules reason instead of acting on a stale menu.
   *
   * The dispatch-level gates (a playing resolution, a card that is no longer in
   * the hand) are the ones the drag path refuses **silently**; they speak
   * through the shared rejection-feedback choke point here, so a chosen action
   * is never a dead click (AC5). A rules-level refusal is toasted exactly once
   * by the seam itself (`commitPlay` / `commitMomentPlayOnSlot`).
   *
   * @param handIndex The pressed card's live hand position.
   * @param slotIndex The 0-based timeline slot the action names.
   * @returns The seam's {@link LegalityResult}, so the caller learns why a
   *   refusal happened.
   */
  dispatchHandPlay(handIndex: number, slotIndex: number): LegalityResult {
    const rejection = this.dispatchHandGate(handIndex);
    if (rejection) return rejection;
    return this.handleHandDrop(handIndex, slotIndex);
  }

  /**
   * Dispatch the menu's *Discard* action for a hand card.
   *
   * Routes through {@link handleDiscardDrop}, the seam the discard **drag**
   * commits through, so the menu discards the same batch (the pressed card, or
   * its pending selection), with the same atomic refusal, one undo step,
   * flights and settle (parent AC3). The dispatch-level gates speak through the
   * shared rejection seam as in {@link dispatchHandPlay}; the rules-level
   * refusal is toasted once by `commitDiscard` (AC5).
   *
   * @param handIndex The pressed card's live hand position.
   * @returns The seam's {@link LegalityResult}.
   */
  dispatchHandDiscard(handIndex: number): LegalityResult {
    const rejection = this.dispatchHandGate(handIndex);
    if (rejection) return rejection;
    // `commitDiscard` refuses an in-flight discard **silently** (its own
    // presentation guard), so the menu surfaces that seam refusal here with the
    // same copy; the transition's rules refusal below it is toasted by the seam
    // itself.
    if (this.discardPresentationActive) {
      return this.rejectMenuAction('The discarded card is still settling.');
    }
    return this.handleDiscardDrop(handIndex);
  }

  /**
   * Dispatch the menu's *Move up* / *Move down* action for a timeline stack.
   *
   * The single step is resolved here and committed through
   * {@link handleBoardStackDrop} — the one legality seam that decides which
   * gesture a timeline release means — so the menu's move applies the same
   * `move-timeline-card` transition, one undo step, whole-stack slide and
   * settle as tapping a highlighted target or dragging the stack (parent AC3).
   * No rule is re-derived: the transition refuses a destination the menu should
   * not have offered, and its reason is toasted by `commitStackMove` (AC5).
   *
   * The dispatch gates mirror the click and drag-pickup vetoes: only the
   * player's own stack, never during a resolution, and never while a pending
   * hand play owns the board gestures.
   *
   * @param side The stack's side (only `'player'` is actionable).
   * @param slotIndex The 0-based timeline slot holding the whole stack.
   * @param direction `up` for the later (higher-numbered, drawn to the right)
   *   adjacent slot, `down` for the earlier (lower-numbered, drawn to the left)
   *   one.
   * @returns The seam's {@link LegalityResult}.
   */
  dispatchStackMove(
    side: BoardSide,
    slotIndex: number,
    direction: StackMoveDirection,
  ): LegalityResult {
    const rejection = this.dispatchStackGate(side, slotIndex);
    if (rejection) return rejection;
    const targetSlot = direction === 'up' ? slotIndex + 1 : slotIndex - 1;
    if (targetSlot < 0 || targetSlot >= BOARD_SLOT_COUNT) {
      return this.rejectMenuAction('That stack cannot move there.');
    }
    return this.handleBoardStackDrop(slotIndex, targetSlot);
  }

  /**
   * Dispatch the menu's *Discard* (retire) action for a timeline stack.
   *
   * Routes through {@link commitRetire} — the retire seam the click and drop
   * paths commit through — so the whole stack retires as one action, one undo
   * step, one transcript entry per member, with the same flights and settle as
   * the gesture (parent AC3). The retire seam's rules refusal is toasted by
   * `commitRetire` itself (AC5).
   *
   * @param side The stack's side (only `'player'` is actionable).
   * @param slotIndex The 0-based timeline slot holding the whole stack.
   * @returns The seam's {@link LegalityResult}.
   */
  dispatchStackRetire(side: BoardSide, slotIndex: number): LegalityResult {
    const rejection = this.dispatchStackGate(side, slotIndex);
    if (rejection) return rejection;
    return this.commitRetire(slotIndex);
  }

  /**
   * The dispatch-level gates shared by both hand menu actions.
   *
   * These are the refusals the drag seams return **without** a toast, so the
   * menu surfaces them here and the player never chooses a dead action (AC5).
   * The rules themselves stay in the seam the dispatch then calls.
   *
   * @returns The refusal to return, or `null` when the action may be dispatched.
   */
  private dispatchHandGate(handIndex: number): LegalityResult | null {
    if (this.resolutionSequenceActive) {
      return this.rejectMenuAction('The end-of-round resolution is still playing.');
    }
    if (!this.getState().hand[handIndex]) {
      return this.rejectMenuAction(`No card at hand slot ${handIndex}.`);
    }
    return null;
  }

  /**
   * The dispatch-level gates shared by both timeline-stack menu actions.
   *
   * Mirrors the click path's and drag pickup veto's refusals (`handleBoardStackClick`,
   * `boardStackPickupRejection`): only the player's own stack, never during a
   * resolution, and never while a pending hand play owns the board gestures.
   * Those two messages are the shipped ones, so the menu and the gestures speak
   * with one voice.
   *
   * @returns The refusal to return, or `null` when the action may be dispatched.
   */
  private dispatchStackGate(
    side: BoardSide,
    slotIndex: number,
  ): LegalityResult | null {
    if (side !== 'player') {
      return this.rejectMenuAction(MENU_STACK_NOT_PLAYER_REASON);
    }
    if (this.resolutionSequenceActive) {
      return this.rejectMenuAction('The end-of-round resolution is still playing.');
    }
    if (this.selection.length > 0) {
      return this.rejectMenuAction(
        'Finish or clear your hand selection before moving a stack.',
      );
    }
    if (stackDepth(this.getState().board, slotIndex, 'player') === 0) {
      return this.rejectMenuAction('Only your own stack on the timeline can be moved.');
    }
    return null;
  }

  /**
   * Refuse a menu action through the one rejection-feedback choke point.
   *
   * Toast only — a menu action has no dragged card to shake — and it never
   * touches game state, so a refused dispatch leaves the state unchanged
   * (AC5).
   */
  private rejectMenuAction(reason: string): LegalityResult {
    this.animator.rejectPlacement(null, reason);
    return illegalAction(reason);
  }

  // ── Internals ───────────────────────────────────────────

  /** Notify the scene the player's action settled (draw or play). */
  private notifyTurnSettled(state: RisingState, _phase: string): void {
    this.onSpiritTurnSettled?.(state);
  }

  /**
   * Request the context menu for a right-clicked hand face.
   *
   * The hand index is resolved from the live row inside the renderer, never
   * captured here at paint time, and the request is built afresh on every
   * press — so a repaint or an animated reorder can never make the menu act on
   * the wrong card (`RISE-0MWO84ESU0088F0P` AC1/AC5). The pending selection is
   * the controller's model, so it is handed over for the menu's gesture rule.
   */
  private requestHandContextMenu(
    gameObject: Phaser.GameObjects.GameObject,
    pointer: unknown,
  ): void {
    const handler = this.onContextMenu;
    if (!handler) return;
    const position = pointerScreenPosition(pointer);
    if (!position) return;
    const request = this.renderer.contextMenuForHand(gameObject, this.selection, position);
    if (request) handler(request);
  }

  /**
   * Request the whole-stack context menu for a right-clicked board card.
   *
   * The side, slot and stack membership are resolved from the live board model
   * inside the renderer at event time, so a cascade shift or a repaint can
   * never point the menu at a slot the card has left
   * (`RISE-0MWO84ESU0088F0P` AC2/AC5).
   */
  private requestBoardContextMenu(
    card: Phaser.GameObjects.Container,
    pointer: unknown,
  ): void {
    const handler = this.onContextMenu;
    if (!handler) return;
    const position = pointerScreenPosition(pointer);
    if (!position) return;
    const request = this.renderer.contextMenuForBoardCard(card, position);
    if (request) handler(request);
  }

  /** Wire per-sprite pointer handlers for the hand. */
  private wireCardInteractivity(): void {
    this.renderer.handView.getSprites().forEach((sprite) => {
      const gameObject = sprite as Phaser.GameObjects.Container;

      // One button-discriminating wiring for every card face
      // (`RISE-0MWO84ESU0088F0P` AC4/AC5): a primary press/release owns the
      // click-to-select gesture, a secondary press asks for the context menu
      // and its release is swallowed, so a right-click never toggles the
      // selection. The hand index is resolved **at event time**, never
      // captured at paint time (AC1).
      wireCardPointerHandlers(gameObject, {
        onPrimaryDown: () => {
          this.gestureDragged = false;
        },
        onPrimaryUp: () => {
          if (this.gestureDragged) {
            this.gestureDragged = false;
            return;
          }
          // Derived on demand, not captured: after an animated reorder the
          // sprites keep their objects in a new order, so a captured index would
          // select the wrong card (RISE-0MWCQA5VB003H029 AC3/AC5).
          const index = this.handIndexForSprite(gameObject);
          if (index >= 0) this.handleHandCardClick(index);
        },
        onSecondaryDown: (pointer) => this.requestHandContextMenu(gameObject, pointer),
      });
    });

    this.registerHandDraggables();
  }

  /**
   * Wire every rendered board card with the retire gesture or the
   * slot-consistent click, and register the player's timeline cards as
   * draggables (RISE-0MWKLL30H008RCHX, RISE-0MWBX8G3M004PTKD AC1/AC3).
   *
   * The card face routes to exactly the click the slot zone underneath it
   * routes to ({@link surfaceBoardSlotClick}), so the two surfaces can never
   * disagree: a pending hand play is committed either way, and with no hand
   * card selected a click on the player's own stack **selects** it — from where
   * an adjacent empty slot moves it and the discard pile retires it
   * (RISE-0MWJNMYZ4002CK5V, RISE-0MWKLL30H008RCHX). The stack's **drag handle**
   * is registered separately, once per repaint, by
   * {@link registerBoardStackDraggables}.
   *
   * The wiring follows the `refresh()` repaint lifecycle like
   * {@link wireCardInteractivity}: board containers are destroyed and rebuilt
   * on every repaint, so the handlers die with their container and are
   * re-installed here from the fresh renderer model — no stale handler and no
   * captured slot can outlive a repaint. The slot is resolved **at event time**
   * via {@link TheRisingRenderer.boardCardSlotIndex}, so a card that shifted
   * without a repaint (a cascade beat, a duel) still clicks its live slot;
   * `boardSprites` is the one board model, never duplicated here.
   */
  private wireBoardCardClicks(): void {
    const renderer = this.renderer;
    // A lightweight renderer double (unit harness) provides `boardSlots()` but
    // may omit the board-card model; the wiring simply stays inert there,
    // exactly how `rebuildBoardSlotZones` tolerates a double without
    // `boardRow()` — never a crash in the refresh lifecycle.
    if (
      typeof renderer.findBoardStack !== 'function'
      || typeof renderer.boardCardSlotIndex !== 'function'
    ) {
      return;
    }
    const sides: readonly BoardSide[] = ['player', 'adversary'];
    for (let slot = 0; slot < renderer.boardSlots().length; slot += 1) {
      for (const side of sides) {
        for (const card of renderer.findBoardStack(side, slot)) {
          // The card face routes its **primary** press to the slot click and
          // its **secondary** press to the whole-stack context menu. Only the
          // player's cards offer a menu: an adversary card is not
          // player-controllable, so a right-click on it stays inert
          // (`RISE-0MWO84ESU0088F0P` AC2/AC3). The side is captured from the
          // loop, but the slot itself is still resolved at event time below.
          wireCardPointerHandlers(card, {
            onPrimaryDown: () => {
              const live = renderer.boardCardSlotIndex(card);
              if (live === undefined) return;
              // With a moment selected, a card click names the **slot** the
              // moment is played onto (RISE-0MX0HMVWT002YPMC). Otherwise the
              // click is the ordinary slot gesture.
              const momentId = this.selectedMomentId();
              if (momentId !== null) {
                this.commitMomentPlayOnSlot(momentId, live);
                return;
              }
              this.surfaceBoardSlotClick(live);
            },
            onSecondaryDown:
              side === 'player'
                ? (pointer) => this.requestBoardContextMenu(card, pointer)
                : undefined,
          });
        }
      }
    }
  }

  /**
   * Click a board slot — through its tiled zone **or** an occupying card — and
   * surface any rejection the click produced.
   *
   * The click's legality gate is the slot's `handleBoardSlotClick`/`applyPlay`
   * seam, unchanged; this wrapper only makes a rejected click explain itself.
   * A bare click (nothing selected) previously returned its "Select a card in
   * hand before playing." rejection to a handler that ignored it, so the card
   * swallowed the gesture silently while the exposed slot did too
   * (RISE-0MWBX8G3M004PTKD AC3/Q2=A): both surfaces now speak with the same
   * voice through the single rejection-feedback choke point. With a pending
   * play the rules-level rejection already toasts through `rejectSpirit` inside
   * `commitPlay`, so only the early-return rejections surface here.
   */
  /**
   * Route a board-slot click (tiled zone or occupying card) to the gesture that
   * owns it: a pending **hand** selection plays onto the slot as before, while
   * with no hand card selected a click on the player's stack **selects** it for
   * a move and a click on a highlighted target **completes** the move
   * (RISE-0MWJNMYZ4002CK5V).
   *
   * Keeping one entry point means the tap path and the drag path share the same
   * `move-timeline-card` legality seam, and neither can hijack the other: a
   * pending hand play always wins, so board-stack selection never interferes
   * with hand-card selection or the occupancy click handling
   * (RISE-0MWBX8G3M004PTKD).
   */
  private surfaceBoardSlotClick(slotIndex: number): void {
    const state = this.getState();
    const ownsPlayerStack = stackDepth(state.board, slotIndex, 'player') > 0;
    const moveGestureOwnsClick =
      this.selection.length === 0 && (this.selectedBoardStack !== null || ownsPlayerStack);
    if (moveGestureOwnsClick) {
      const result = this.handleBoardStackClick(slotIndex);
      if (!result.legal && this.selection.length === 0 && result.reason) {
        this.animator.rejectPlacement(null, result.reason);
      }
      return;
    }
    const result = this.handleBoardSlotClick(slotIndex);
    if (!result.legal && this.selection.length === 0 && result.reason) {
      this.animator.rejectPlacement(null, result.reason);
    }
  }

  /**
   * The sprite's **current** hand index.
   *
   * Derived on demand instead of captured, so a reorder that re-lays the row
   * without a repaint cannot leave a click handler pointing at the card's old
   * position (RISE-0MWCQA5VB003H029 AC3/AC5).
   */
  private handIndexForSprite(gameObject: Phaser.GameObjects.GameObject): number {
    return this.renderer.handView.getSprites().indexOf(gameObject);
  }

  /** Register (or re-register) every hand sprite as a draggable card. */
  private registerHandDraggables(): void {
    if (!this.dragManager) return;
    const state = this.getState();
    this.renderer.handView.getSprites().forEach((sprite, index) => {
      const gameObject = sprite as Phaser.GameObjects.Container;
      const spiritId = state.hand[index];
      if (!spiritId) return;
      this.registerHandDraggable(gameObject, { kind: 'hand', handIndex: index, spiritId });
    });
  }

  /**
   * Register one hand sprite with the drag manager and remember its data.
   *
   * Extracted so a reorder can refresh `HandDragData.handIndex` without
   * touching the sprite's pointer handlers (RISE-0MWCQA5VB003H029 AC3).
   */
  private registerHandDraggable(
    gameObject: Phaser.GameObjects.Container,
    data: HandDragData,
  ): void {
    if (!this.dragManager) return;
    this.dragManager.registerDraggable({
      gameObject,
      data,
      canPickUp: (payload) => {
        // Drag start is a primary-button gesture. Phaser only begins a drag
        // while the primary button is down; this explicit gate makes the rule
        // part of the wiring (and unit-testable) so a secondary press can never
        // pick a card up, even if the input layer changes
        // (`RISE-0MWO84ESU0088F0P` AC4).
        if (!isPrimaryPointerEvent(payload.pointer)) return false;
        const dragged = payload.data as HandDragData | undefined;
        const pickupable = dragged ? this.canPickUpHandCard(dragged.spiritId) : false;
        this.pickupVetoed = !pickupable;
        if (!pickupable && dragged) {
          // Inline reason: `resolveReason` only fills one when the callback
          // left it unset, so this names the actual cause of the veto and
          // the fallback below stays the "no drop target" explanation.
          payload.reason = 'That card is no longer in your hand.';
        }
        return pickupable;
      },
      // Explains a vetoed pickup and a release that hit no drop target —
      // the case that used to shake the card without a word and made a
      // missed drop look like a broken control (RISE-0MVN2GP71001C6M5 AC3).
      illegalReason: () =>
        this.resolutionSequenceActive
          ? 'The end-of-round resolution is still playing.'
          : 'Release the card on a highlighted timeline slot or on your discard pile.',
      onDrop: (payload) => {
        const dragged = payload.data as HandDragData | undefined;
        if (!dragged) return;
        const zone = payload.zoneData as RisingDropZoneData | undefined;
        // The pointer's release position is the flight origin for the
        // accepted placement (RISE-0MY6442S0002MTIK); a payload with no
        // pointer keeps the captured resting-hand origin.
        const dropPoint = pointerDropPoint(payload.pointer);
        if (zone === 'discard') {
          this.handleDiscardDrop(dragged.handIndex, dropPoint);
        } else if (zone === 'hand-row') {
          // A release inside the player's hand row on a different slot: the
          // reorder owns the gesture, and the engine has already animated the
          // row by the time `commitReorder` returns (AC1/AC2).
          this.commitHandReorder(dragged.handIndex, payload.pointer);
        } else if (typeof zone === 'number') {
          this.handleHandDrop(dragged.handIndex, zone, dropPoint);
        }
      },
    });
    this.registeredDraggables.push(gameObject);
    this.handDragData.set(gameObject, data);
  }

  /**
   * The slot a board-stack sprite currently occupies, resolved from the live
   * renderer model at event time so a card that shifted without a repaint still
   * moves from its real slot; falls back to the slot captured at registration.
   */
  private liveBoardStackSlot(
    gameObject: Phaser.GameObjects.Container,
    fallback: number,
  ): number {
    const live = this.renderer.boardCardSlotIndex(gameObject);
    return live ?? fallback;
  }

  /**
   * Whether a hand card may be picked up — the **hand pickup veto**.
   *
   * A card that is no longer in the hand cannot be dragged; the veto is
   * surfaced through the illegal-feedback seam, so a stale sprite never
   * becomes a silent, broken drag. Public so a controller-level unit test can
   * pin the veto without a live scene (RISE-0MWKLL30H008RCHX AC6).
   */
  canPickUpHandCard(spiritId: string): boolean {
    return this.getState().hand.includes(spiritId);
  }

  /**
   * Whether a timeline stack may be picked up — the **board pickup veto**
   * (RISE-0MWKLL30H008RCHX AC6).
   *
   * A stack is picked up only while its card is still on the timeline and at
   * least one of its **two** destinations is legal: an adjacent completely-empty
   * slot ({@link getBoardStackMoveTargets}) for a move, or the player's discard
   * pile ({@link retireResult}) for a retire. Public so a controller-level unit
   * test can pin the veto without a live drag manager.
   */
  canPickUpBoardStack(slotIndex: number, spiritId: string): boolean {
    return this.boardStackPickupRejection(slotIndex, spiritId) === null;
  }

  /**
   * The player-facing reason a timeline stack may not be picked up, or `null`
   * when it may.
   *
   * One seam with the drop acceptance, the drag highlight and the click
   * rejection, so the pickup veto can never disagree with where the stack may
   * actually go: a pending hand play owns the board gestures, a card that has
   * left the timeline has nowhere to go, and a stack with no legal destination
   * at all is refused with the rules reason the retire seam gives.
   */
  boardStackPickupRejection(slotIndex: number, spiritId: string): string | null {
    if (this.resolutionSequenceActive) {
      return 'The end-of-round resolution is still playing.';
    }
    const onBoard = stackMembers(this.getState().board, slotIndex, 'player').some(
      (member) => member.spiritId === spiritId,
    );
    if (!onBoard) {
      return 'That card is no longer on the timeline.';
    }
    if (this.selection.length > 0) {
      // A pending hand play owns the board gestures; dragging a stack would
      // hijack it (RISE-0MWBX8G3M004PTKD interaction risk).
      return 'Finish or clear your hand selection before moving a stack.';
    }
    return this.boardStackDestinationRejection(slotIndex);
  }

  /**
   * The reason the stack at `slotIndex` has **no destination at all**, or
   * `null` when at least one of its two gestures is legal
   * (RISE-0MWKLL30H008RCHX AC4).
   *
   * This is the one place that decides whether a stack "cannot move": a move to
   * an adjacent empty slot and a retire to the discard pile are asked in turn,
   * and only when both refuse does the player get told — naming both
   * destinations and the rules reason the retire seam gives.
   */
  private boardStackDestinationRejection(slotIndex: number): string | null {
    if (this.getBoardStackMoveTargets(slotIndex).length > 0) return null;
    const retire = this.retireResult(slotIndex);
    if (retire.legal) return null;
    const reason = retire.reason ?? '';
    return `${TIMELINE_STACK_DESTINATION_REASON} ${reason}`.trim();
  }

  /**
   * Register the **top card of every player board stack** as a draggable
   * (RISE-0MWJNMYZ4002CK5V, RISE-0MWKLL30H008RCHX).
   *
   * **Every** member of a player stack is a handle, so a drag of the top card or
   * of any card fanned behind it carries the whole stack's source slot — a
   * fanned member that is visibly picked up must never look dead. **One**
   * registration shape serves both timeline gestures: the drop zone decides
   * whether the release means a move or a retire. Registration
   * follows the `refresh()` repaint lifecycle: the sprites are destroyed and
   * rebuilt on every repaint, so the handlers die with them and are re-installed
   * here from the fresh renderer model — no stale handler or captured slot can
   * outlive a repaint.
   *
   * A pickup is vetoed through {@link boardStackPickupRejection}, which also
   * carries the "no adjacent empty slot" and "hand play pending" rules.
   */
  private registerBoardStackDraggables(): void {
    if (!this.dragManager) return;
    // A lightweight renderer double (unit harness) may omit the board-card
    // model; the wiring simply stays inert there, like `wireBoardCardClicks`.
    if (
      typeof this.renderer.findBoardCardAtSlot !== 'function'
      || typeof this.renderer.boardCardSlotIndex !== 'function'
    ) {
      return;
    }
    const state = this.getState();
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const members = stackMembers(state.board, slot, 'player');
      if (members.length === 0) continue;
      for (const member of members) {
        const located = this.renderer.findBoardCardAtSlot('player', member.spiritId);
        if (!located) continue;
        this.registerStackDragHandle(located.sprite as Phaser.GameObjects.Container, slot, member.spiritId);
      }
    }
  }

  /**
   * Register one member of the player stack at `slotIndex` as a drag handle.
   *
   * Split out of {@link registerBoardStackDraggables} so every member of a fanned
   * stack gets its own registration from one code path: the payload is the same
   * shape for all of them and only the picked-up card differs, which is what the
   * pickup veto re-checks for staleness.
   */
  private registerStackDragHandle(
    gameObject: Phaser.GameObjects.Container,
    slot: number,
    spiritId: string,
  ): void {
    if (!this.dragManager) return;
    const data: BoardStackDragData = {
      kind: 'board-stack',
      slotIndex: slot,
      spiritId,
    };
    this.dragManager.registerDraggable({
      gameObject,
      data,
      canPickUp: (payload) => {
        // A stack is picked up by a primary-button drag only; a secondary
        // press asks for its context menu instead
        // (`RISE-0MWO84ESU0088F0P` AC4).
        if (!isPrimaryPointerEvent(payload.pointer)) return false;
        const dragged = payload.data as BoardStackDragData | undefined;
        if (!dragged) return false;
        const live = this.liveBoardStackSlot(gameObject, slot);
        const reason = this.boardStackPickupRejection(live, dragged.spiritId);
        this.pickupVetoed = reason !== null;
        if (reason !== null) payload.reason = reason;
        return reason === null;
      },
      illegalReason: () =>
        this.resolutionSequenceActive
          ? 'The end-of-round resolution is still playing.'
          : TIMELINE_STACK_DESTINATION_REASON,
      onDrop: (payload) => {
        // The slot is resolved from the live model at drop time, so a card that
        // shifted between pickup and release still acts from its real slot; the
        // zone — never the payload — names the action.
        const live = this.liveBoardStackSlot(gameObject, slot);
        // The held member's landing flight starts at the pointer's release
        // position (RISE-0MY6442S0002MTIK); a payload with no pointer keeps
        // the slot-derived origin.
        const point = pointerDropPoint(payload.pointer);
        const dragged = payload.data as BoardStackDragData | undefined;
        const dropOrigin = point
          ? { point, cardId: dragged?.spiritId }
          : undefined;
        this.handleBoardStackDrop(
          live,
          payload.zoneData as RisingDropZoneData | undefined,
          dropOrigin,
        );
      },
    });
    this.registeredDraggables.push(gameObject);
    this.boardStackDragData.set(gameObject, data);
  }

  /** Rebuild the draw-deck hit zone (a click draws the front card). */
  private rebuildDrawZone(): void {
    this.clearDrawZone();
    const layout = this.renderer.getLayout();
    const zone = this.scene.add.zone(layout.drawDeck.center.x, layout.drawDeck.center.y, RISING_CARD_W, RISING_CARD_H);
    zone.setInteractive({ useHandCursor: true });
    zone.setName('draw-deck-zone');
    zone.on('pointerup', (pointer: unknown) => {
      // A secondary press never draws: the deck offers no menu and must not
      // change state on right-click (`RISE-0MWO84ESU0088F0P` AC3/AC4).
      if (!isPrimaryPointerEvent(pointer)) return;
      this.handleDrawCard();
    });
    this.drawZone = zone;
  }

  /** Destroy the draw-deck hit zone. */
  private clearDrawZone(): void {
    if (!this.drawZone) return;
    this.drawZone.destroy();
    this.drawZone = null;
  }

  /**
   * Rebuild the player discard-zone hit zone (RISE-0MVLJDY46000S9I7 AC2/AC3).
   *
   * Positioned from the layout document's `discard` anchor (never hard-coded
   * pixels), which places the pile at the far right of the player row, right
   * of the hand (RISE-0MX5UZAX4001TQ8K AC1/AC4): clicking the zone discards
   * the selected hand card, and a dragged
   * hand card dropped onto it discards too (the same legality gate as the
   * click path). The adversary discard pile is presentation-only — no zone.
   */
  private rebuildDiscardZone(): void {
    this.clearDiscardZone();
    const layout = this.renderer.getLayout();
    const zone = this.scene.add.zone(
      layout.discard.center.x,
      layout.discard.center.y,
      RISING_CARD_W,
      RISING_CARD_H,
    );
    zone.setRectangleDropZone(RISING_CARD_W, RISING_CARD_H);
    zone.setName('discard-zone');
    zone.on('pointerdown', (pointer: unknown) => {
      // The discard pile is not a menu target; a right-click on it changes no
      // state (`RISE-0MWO84ESU0088F0P` AC3/AC4).
      if (!isPrimaryPointerEvent(pointer)) return;
      this.handleDiscardZoneClick();
    });

    this.dragManager?.registerDropZone({
      zone,
      data: 'discard' as const,
      canAccept: (payload) => {
        const dragged = payload.data as RisingDragData | undefined;
        if (!dragged) return false;
        // A timeline stack carries its **slot**, not a hand set: the same retire
        // legality seam decides the retire drop and the click rejection, so the
        // highlight can never advertise a retire the rules would refuse
        // (RISE-0MWKLL30H008RCHX AC4).
        if (isBoardStackDragData(dragged)) {
          const ok = this.canAcceptRetireDrop(dragged.slotIndex);
          return ok;
        }

        // The drag carries the whole selection when the pressed card belongs
        // to it, so the highlight accepts or refuses the **carried set** —
        // never just the pressed card — from the same set-level legality the
        // click path uses (RISE-0MW3UHNTF00958JQ AC4).
        return this.canAcceptDiscardDrop(this.discardIdsFor(dragged.spiritId));
      },
      // Explains a refused discard drop (the zone resolver wins over the
      // draggable's for dropped cards, see DragDropManager).
      illegalReason: (payload) => {
        const dragged = payload.data as RisingDragData | undefined;
        if (!dragged) return undefined;
        if (isBoardStackDragData(dragged)) {
          return this.retireRejectionReason(dragged.slotIndex);
        }

        return this.discardRejectionReason(this.discardIdsFor(dragged.spiritId));
      },
    });
    this.discardZone = zone;
  }

  /** Destroy the discard-zone hit zone and unregister its drop target. */
  private clearDiscardZone(): void {
    if (!this.discardZone) return;
    this.dragManager?.unregisterDropZone(this.discardZone);
    this.discardZone.destroy();
    this.discardZone = null;
  }

  // ── Inside-hand reorder (RISE-0MWCQA5VB003H029) ─────────

  /**
   * Rebuild the player hand row's drop zone.
   *
   * The zone is the `DragDropManager` drop target that makes the existing
   * `onDrop` own the reorder gesture (rather than a second, engine-internal
   * drag lifecycle on the same pointer — see the parent plan). Its geometry is
   * the **card row envelope**, so it never overlaps the discard pile to its
   * left or the board slots above it: a pile release therefore keeps the pile
   * path and only a release inside the row can reorder (AC2).
   */
  private rebuildHandRowZone(): void {
    this.clearHandRowZone();
    if (!this.dragManager) return;
    const envelope = this.handRowEnvelope();
    if (!envelope) return;

    const zone = this.scene.add.zone(
      envelope.centerX,
      envelope.centerY,
      envelope.width,
      envelope.height,
    );
    zone.setRectangleDropZone(envelope.width, envelope.height);
    zone.setName('hand-row-zone');

    this.dragManager.registerDropZone({
      zone,
      data: 'hand-row' as const,
      canAccept: (payload) => {
        const dragged = payload.data as RisingDragData | undefined;
        if (!dragged) return false;
        // A timeline stack never reorders into the hand row; a release there is
        // a deliberate miss, explained rather than swallowed as the hand's
        // silent "put it back" cancel (RISE-0MWKLL30H008RCHX). The reason names
        // both of a stack's real destinations.
        if (isBoardStackDragData(dragged)) {
          payload.reason = TIMELINE_STACK_DESTINATION_REASON;
          return false;
        }

        // Only a **single** hand card reorders: the multi-card fan is a play,
        // and releasing it back on the hand row stays the silent cancel it
        // always was (AC2/AC5).
        if (this.selection.length > 1 && this.selection.includes(dragged.handIndex)) {
          return false;
        }
        const to = this.reorderTargetForPointer(payload.pointer, dragged.handIndex);
        return to !== null && to !== dragged.handIndex;
      },
      // A release on the card's own slot (or with no real move) is a silent
      // "put it back": `onIllegal` recognises the hand-row zone and never
      // raises a toast for it. A refused timeline card is the exception — it
      // names its own destination.
      illegalReason: (payload) =>
        isBoardStackDragData(payload.data as RisingDragData | undefined)
          ? TIMELINE_STACK_DESTINATION_REASON
          : undefined,
    });
    this.handRowZone = zone;
  }

  /** Destroy the hand-row drop zone and unregister it. */
  private clearHandRowZone(): void {
    if (!this.handRowZone) return;
    this.dragManager?.unregisterDropZone(this.handRowZone);
    this.handRowZone.destroy();
    this.handRowZone = null;
  }

  /**
   * The player hand row's screen envelope, in scene coordinates.
   *
   * Derived from the engine's own resting positions (`getBasePosition`), never
   * from layout guesses, so it follows the row when the hand changes size. The
   * X span is the card row itself (leaving the discard pile to its left
   * untouched); the Y span mirrors the engine's hand-row band so a release a
   * little above or below the row still reorders.
   */
  private handRowEnvelope(): {
    centerX: number;
    centerY: number;
    width: number;
    height: number;
  } | null {
    const count = this.getState().hand.length;
    if (count === 0) return null;
    const view = this.renderer.handView;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let index = 0; index < count; index += 1) {
      const base = view.getBasePosition(index);
      if (!base) continue;
      minX = Math.min(minX, base.x);
      maxX = Math.max(maxX, base.x);
      minY = Math.min(minY, base.y);
      maxY = Math.max(maxY, base.y);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
    const left = minX - RISING_CARD_W / 2;
    const right = maxX + RISING_CARD_W / 2;
    return {
      centerX: (left + right) / 2,
      centerY: (minY + maxY) / 2,
      width: Math.max(1, right - left),
      height: (maxY - minY) + RISING_CARD_H + 2 * HAND_REORDER_BAND_PADDING,
    };
  }

  /** The insertion index a reorder of `sourceIndex` would land on, or `null`. */
  private reorderTargetForPointer(
    pointer: Phaser.Input.Pointer | undefined,
    sourceIndex: number,
  ): number | null {
    if (!pointer) return null;
    const x = typeof pointer.worldX === 'number' ? pointer.worldX : pointer.x;
    const y = typeof pointer.worldY === 'number' ? pointer.worldY : pointer.y;
    return this.reorderTargetFromPoint(x, y, sourceIndex);
  }

  /**
   * The reorder target for a scene point, or `null` when the point is not a
   * reorder (outside the row band, outside the row's X span, or no move).
   */
  private reorderTargetFromPoint(x: number, y: number, sourceIndex: number): number | null {
    const view = this.renderer.handView;
    if (!view.isPointerInHandRowBand(y)) return null;
    const envelope = this.handRowEnvelope();
    if (!envelope) return null;
    if (Math.abs(x - envelope.centerX) > envelope.width / 2) return null;
    return view.computeReorderInsertionIndex(x, sourceIndex);
  }

  /**
   * Show the engine's insertion marker while a lone hand card is dragged over
   * the row (AC1). The marker lives in the view and is cleared whenever the
   * pointer leaves the row or the release is a no-op.
   */
  private previewHandReorder(sourceIndex: number, x: number, y: number): void {
    const to = this.reorderTargetFromPoint(x, y, sourceIndex);
    if (to === null || to === sourceIndex) {
      this.clearHandReorderPreview();
      return;
    }
    this.renderer.handView.previewReorder(x, y, sourceIndex);
  }

  /**
   * Clear the engine's transient insertion marker, if any.
   *
   * The engine has no dedicated `hide` call, so this previews a point far
   * outside the hand-row band: `previewReorder` clears the marker and returns
   * `null` when nothing will move.
   */
  private clearHandReorderPreview(): void {
    this.renderer.handView.previewReorder(0, Number.NEGATIVE_INFINITY, 0);
  }

  /**
   * Commit a release inside the hand row.
   *
   * The view performs the animated re-layout, plays `sfx-card-swap` through the
   * scene's sound manager and emits `cardreorder`; {@link onHandReorder} then
   * owns the model, history and re-wire. A release that is not a real move is
   * a no-op here (the zone's `canAccept` normally prevents this path).
   */
  private commitHandReorder(
    from: number,
    pointer: Phaser.Input.Pointer | undefined,
  ): void {
    const to = this.reorderTargetForPointer(pointer, from);
    if (to === null || to === from) return;
    this.renderer.handView.commitReorder(from, to);
  }

  /**
   * Re-wire the light state an animated reorder does not repaint (AC3).
   *
   * - every draggable is re-registered so `HandDragData.handIndex` points at
   *   the card's new position (and the next drag's `onDrop` reads the new
   *   index);
   * - the hand depth band is re-applied, because the engine commit re-assigns
   *   `depth = index` for its row tween;
   * - the controller's index-based selection is remapped by **card identity**,
   *   never by index, so it can never end up pointing at a different card. Its
   *   painted highlight is repainted by the next `refresh()` like any other
   *   selection repaint.
   */
  private afterHandReorder(before: RisingState, after: RisingState): void {
    this.unregisterDraggables();
    this.registerHandDraggables();
    this.renderer.applyHandDepths(this.renderer.handView);
    this.selection = this.selection
      .map((index) => after.hand.indexOf(before.hand[index] ?? ''))
      .filter((index) => index >= 0);
  }

  /**
   * Rebuild the interactive board-slot zones (one per shared slot).
   *
   * The zones **tile** the timeline row: one cell per slot, edge to edge across
   * the row envelope, with {@link RISING_SLOT_DROP_PADDING} of vertical
   * tolerance. A card-sized zone at each slot left dead strips between slots and
   * above/below the row that are visibly part of the timeline but hit no zone,
   * so a near miss fell through to the drag-end branch and shook the card
   * without a word — indistinguishable from a broken drag
   * (RISE-0MVN2GP71001C6M5).
   *
   * Every cell still carries the **same** legality gate and reason resolver as
   * the click path, so a wider hit area changes which slot a release resolves
   * to, never which plays are legal.
   */
  private rebuildBoardSlotZones(): void {
    this.clearBoardSlotZones();
    // The centres come from the renderer's established `boardSlots()` contract,
    // which every renderer (and every test double) provides. The pitch is read
    // from the one shared row-geometry helper when the renderer exposes it
    // (RISE-0MVWVW3J8003QBCX AC1); a lightweight renderer double that only
    // implements `boardSlots()` falls back to deriving the pitch from two
    // adjacent centres, which is the same evenly spaced value.
    const centres = this.renderer.boardSlots();
    const row = typeof this.renderer.boardRow === 'function' ? this.renderer.boardRow() : undefined;
    const pitch =
      row?.pitch ?? (centres.length > 1 ? centres[1].x - centres[0].x : RISING_CARD_W);
    const zoneWidth = Math.max(RISING_CARD_W, pitch);
    const zoneHeight = RISING_CARD_H + RISING_SLOT_DROP_PADDING * 2;
    for (let slot = 0; slot < centres.length; slot += 1) {
      const position = centres[slot];
      const zone = this.scene.add.zone(position.x, position.y, zoneWidth, zoneHeight);
      zone.setRectangleDropZone(zoneWidth, zoneHeight);
      zone.setName(`board-slot-${slot}`);
      zone.on('pointerdown', (pointer: unknown) => {
        // Right-clicking an empty slot (or a slot the card faces leave
        // half-covered) opens no menu and must not run the click gesture
        // (`RISE-0MWO84ESU0088F0P` AC3/AC4).
        if (!isPrimaryPointerEvent(pointer)) return;
        this.surfaceBoardSlotClick(slot);
      });

      this.dragManager?.registerDropZone({
        zone,
        data: slot,
        canAccept: (payload) => {
          const dragged = payload.data as RisingDragData | undefined;
          if (!dragged) return false;
          if (isBoardStackDragData(dragged)) {
            // A stack counts a slot as a destination only when it is an
            // adjacent, completely-empty target — the same seam the tap path
            // and the drag highlight use (a retire destination, the discard
            // pile, is a different zone).
            return this.getBoardStackMoveTargets(dragged.slotIndex).includes(slot);

          }
          // A multi-card drag whose fan straddles two slot cells is refused
          // before the rules are asked: one action lands in **one** slot, so
          // the toast says so instead of silently choosing the leader's slot
          // (parent AC5).
          if (this.selectionDragSpansSlots(slot)) {
            payload.reason = MULTI_CARD_ONE_SLOT_REASON;
            return false;
          }
          return this.canAcceptHandDrop(dragged.spiritId, slot);
        },
        // Explains a refused drop onto this slot (the zone resolver wins over
        // the draggable's for dropped cards, see DragDropManager).
        illegalReason: (payload) => {
          const dragged = payload.data as RisingDragData | undefined;
          if (!dragged) return undefined;
          if (isBoardStackDragData(dragged)) {
            if (this.resolutionSequenceActive) {
              return 'The end-of-round resolution is still playing.';
            }
            const reason = evaluateMoveStackOnTimeline(
              this.getState(),
              dragged.slotIndex,
              slot,
            );
            if (reason.legal) return undefined;
            // The slot refused the move; name the stack's other destination so
            // a refused release never reads as a broken drag
            // (RISE-0MWKLL30H008RCHX AC1/AC4).
            return `${reason.reason ?? ''} ${TIMELINE_STACK_DESTINATION_REASON}`.trim();

          }
          if (this.selectionDragSpansSlots(slot)) {
            return MULTI_CARD_ONE_SLOT_REASON;
          }
          return this.handDropRejectionReason(dragged.spiritId, slot);
        },
      });
      this.boardSlots.push(zone);
    }
  }

  /**
   * Whether a dragged hand card may be dropped at a board slot.
   *
   * Legality is evaluated for the **whole play** the gesture carries: the
   * pending selection when the pressed card belongs to it, otherwise just the
   * pressed card. A drop is only offered where every card can land.
   */
  private canAcceptHandDrop(spiritId: string, slotIndex: number): boolean {
    if (this.resolutionSequenceActive) return false;
    return this.handDropResult(spiritId, slotIndex).legal;
  }

  /**
   * The legality of dropping a hand card at a board slot, with the rules
   * layer's player-facing explanation for an illegal one.
   *
   * One legality source for the highlight path, the click path and the
   * drag-drop rejection reason (mirrors {@link canAcceptHandDrop}). The play is
   * the pending selection when the pressed card is part of it, so a highlight
   * can never advertise a slot that would refuse one of the selected cards.
   */
  private handDropResult(spiritId: string, slotIndex: number): LegalityResult {
    const state = this.getState();
    if (!state.hand.includes(spiritId)) {
      return illegalAction('That card is no longer in hand.');
    }
    // A play carrying a moment plus anything else is refused atomically — the
    // same refusal the click and drop paths give, so the highlight, the drop
    // acceptance and the toast can never disagree (RISE-0MY63YK7H0082GWW AC3).
    const playIndexes = this.playHandIndexes(state.hand.indexOf(spiritId));
    const playContainsMoment = playIndexes.some((index) => {
      const cardId = state.hand[index];
      return cardId !== undefined && isMomentId(cardId);
    });
    if (playContainsMoment && playIndexes.length > 1) {
      return illegalAction(MIXED_MOMENT_PLAY_REASON);
    }
    const play = this.playSpiritIdsFor(spiritId);
    return applyPlay(state, play, slotIndex).result;
  }

  /**
   * The player-facing reason a hand-card drop onto a board slot was refused,
   * or `undefined` when the drop is legal.
   */
  private handDropRejectionReason(
    spiritId: string,
    slotIndex: number,
  ): string | undefined {
    if (this.resolutionSequenceActive) {
      return 'The end-of-round resolution is still playing.';
    }
    const result = this.handDropResult(spiritId, slotIndex);
    return result.legal ? undefined : result.reason;
  }

  /**
   * The legality of discarding a carried **set** of hand cards, with the
   * rules layer's player-facing explanation for an illegal one.
   *
   * One legality source for the click path, the highlight path and the
   * drag-drop rejection reason (AC6, mirrors {@link handDropResult}): the set
   * is resolved once, in hand order, and routed through the same
   * `discard-spirit` transition — so the drop highlight and the click rejection
   * reason cannot disagree for the same set.
   */
  private discardResult(spiritIds: readonly string[]): LegalityResult {
    const state = this.getState();
    for (const spiritId of spiritIds) {
      if (!state.hand.includes(spiritId)) {
        return illegalAction('That card is no longer in hand.');
      }
    }
    return transition(state, { type: 'discard-spirit', spiritIds }).result;
  }

  /**
   * The player-facing reason a hand-card discard was refused, or `undefined`
   * when the discard is legal.
   */
  private discardRejectionReason(spiritIds: readonly string[]): string | undefined {
    if (this.resolutionSequenceActive) {
      return 'The end-of-round resolution is still playing.';
    }
    const result = this.discardResult(spiritIds);
    return result.legal ? undefined : result.reason;
  }

  /**
   * Whether a dragged hand card may be dropped onto the discard zone — the
   * same legality gate the click path uses, so the hand-drop path stays
   * legality-driven (RISE-0MVLJDY46000S9I7 AC3).
   */
  private canAcceptDiscardDrop(spiritIds: readonly string[]): boolean {
    if (this.resolutionSequenceActive) return false;
    return this.discardResult(spiritIds).legal;
  }

  /**
   * Whether a drag that ended without a drop target was released over the
   * player's own hand **cards** — i.e. the player put the card back.
   *
   * The card came out of the hand, so returning it there is an intentional
   * cancel and must stay silent; a release anywhere else (the timeline strip, a
   * slot the rules refuse, the HUD) is explained instead
   * (RISE-0MVN2GP71001C6M5 AC3). The hand row's card band — not the whole
   * overlapping bottom band — is the boundary, so a release just below the
   * timeline is still treated as a miss and explained.
   */
  private isReturnToHandRelease(pointer: Phaser.Input.Pointer | undefined): boolean {
    if (!pointer) return false;
    const { center } = this.renderer.getLayout().hand;
    const y = typeof pointer.worldY === 'number' ? pointer.worldY : pointer.y;
    return y >= center.y - RISING_CARD_H / 2;
  }

  /**
   * The board slots that would legally accept the dragged card.
   *
   * The play is the pending selection when the pressed card belongs to it, so
   * the highlights advertise exactly the slots the whole gang can land in.
   */
  getValidDropSlots(data: RisingDragData): number[] {
    if (isBoardStackDragData(data)) {
      // A stack's **slot** destinations are its adjacent empty targets; the
      // retire destination (the discard pile) is a separate zone, so it is
      // never advertised as a slot (RISE-0MWKLL30H008RCHX AC1/AC2).
      return this.getBoardStackMoveTargets(data.slotIndex);
    }

    const slots: number[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (this.canAcceptHandDrop(data.spiritId, slot)) slots.push(slot);
    }
    return slots;
  }

  /**
   * Paint the drop highlights for the current selection (or clear them).
   *
   * One source of truth for the highlight path: the same
   * {@link getValidDropSlots} the drag uses, so the selection lights exactly
   * the slots a drag of it would accept (RISE-0MVN2GP71001C6M5 AC2).
   */
  private highlightDropSlotsForSelection(): void {
    if (this.selection.length === 0) {
      this.renderer.clearBoardSlotHighlights();
      return;
    }
    // A selection holding a moment plus anything else can never be played
    // (a moment is its own single-card play), so no slot advertises it as a
    // legal drop (RISE-0MY63YK7H0082GWW AC4).
    if (this.selection.length > 1 && this.selectionContainsMoment()) {
      this.renderer.clearBoardSlotHighlights();
      return;
    }
    const pressed = this.selection[this.selection.length - 1]!;
    const cardId = this.getState().hand[pressed];
    if (!cardId) {
      this.renderer.clearBoardSlotHighlights();
      return;
    }
    if (isMomentId(cardId)) {
      // A moment targets a slot under the shared placement gate, so its
      // highlights are the slots it may legally be played to
      // ({@link momentTargetSlots}).
      this.renderer.setBoardSlotHighlights(this.momentTargetSlots(cardId));
      return;
    }
    this.renderer.setBoardSlotHighlights(
      this.getValidDropSlots({ kind: 'hand', handIndex: pressed, spiritId: cardId }),
    );
  }

  /**
   * Explain why the pending selection cannot be played into **any** timeline
   * slot, and report whether that was the case.
   *
   * With ordered placement most hands hold a card that no slot accepts; the
   * highlight set is then empty, and without this the player lifts the cards,
   * sees no guidance at all and every release is refused — which is exactly
   * what "drag and drop doesn't work" looked like (RISE-0MVN2GP71001C6M5 AC3).
   * The reason is the rules layer's, rendered through the single
   * rejection-feedback choke point (toast only — the cards are not being
   * refused at a slot, so nothing shakes).
   */
  private explainNoLegalSlotForSelection(): boolean {
    if (this.selection.length === 0) return false;
    // A moment is never explained by the "no legal slot for this selection"
    // path — it targets a board slot under the placement gate and its
    // rejection is explained when a slot is clicked. A selection containing a
    // moment is likewise exempt (RISE-0MWR1A414003RSF3 AC4,
    // RISE-0MY63YK7H0082GWW AC4).
    if (this.selectionContainsMoment()) return false;
    const pressed = this.selection[this.selection.length - 1]!;
    const spiritId = this.getState().hand[pressed];
    if (!spiritId) return false;
    const slots = this.getValidDropSlots({ kind: 'hand', handIndex: pressed, spiritId });
    if (slots.length > 0) return false;
    this.animator.rejectPlacement(null, this.noLegalSlotReasonForSelection());
    return true;
  }

  /**
   * Explain why a hand card cannot be played into **any** timeline slot.
   *
   * Kept for the drag path, which knows only the pressed card: when that card
   * belongs to the pending selection the whole play is explained instead.
   */
  private explainNoLegalSlot(spiritId: string): boolean {
    if (this.selection.length > 0 && this.selection.includes(this.getState().hand.indexOf(spiritId))) {
      return this.explainNoLegalSlotForSelection();
    }
    const handIndex = this.getState().hand.indexOf(spiritId);
    if (handIndex < 0) return false;
    const slots = this.getValidDropSlots({ kind: 'hand', handIndex, spiritId });
    if (slots.length > 0) return false;
    this.animator.rejectPlacement(null, this.noLegalSlotReason(spiritId));
    return true;
  }

  /**
   * The player-facing reason the pending selection cannot be placed into any
   * slot.
   *
   * Prefers the rules layer's own explanation when every slot reports the same
   * one, and falls back to a group-naming message when the slots disagree, so
   * the player is never told nothing at all. The rules reason already names the
   * offending card of an atomic rejection.
   */
  private noLegalSlotReasonForSelection(): string {
    const ids = this.selection
      .map((index) => this.getState().hand[index])
      .filter((id): id is string => id !== undefined);
    if (ids.length === 0) return 'Select a card in hand before playing.';
    return this.noLegalSlotReason(ids);
  }

  /**
   * The player-facing reason a hand card — or a whole play — cannot be placed
   * into any slot.
   *
   * Prefers the rules layer's own explanation when every slot reports the same
   * one ("… must be placed at or after slot 1 (d. 1243)"), and falls back to a
   * card-naming message when the slots disagree, so the player is never told
   * nothing at all.
   */
  private noLegalSlotReason(spiritOrIds: string | readonly string[]): string {
    const ids = typeof spiritOrIds === 'string' ? [spiritOrIds] : spiritOrIds;
    const name = ids
      .map((id) => this.rosterById.get(id)?.name ?? 'That spirit')
      .join(' + ');
    const reasons = new Set<string>();
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const result = applyPlay(this.getState(), ids, slot).result;
      if (!result.legal && result.reason) reasons.add(result.reason);
    }
    if (this.resolutionSequenceActive) {
      return 'The end-of-round resolution is still playing.';
    }
    if (reasons.size === 1) {
      const [reason] = [...reasons];
      return `${name} cannot be played: ${reason}`;
    }
    return ids.length > 1
      ? `${name} cannot be played together onto the timeline right now — discard them or play different cards.`
      : `${name} cannot be played onto the timeline right now — discard it or play a different card.`;
  }

  /** Destroy and unregister the current board-slot zones. */
  private clearBoardSlotZones(): void {
    for (const zone of this.boardSlots) {
      this.dragManager?.unregisterDropZone(zone);
      zone.destroy();
    }
    this.boardSlots = [];
  }

  /** Unregister every draggable (call before a renderer rebuild). */
  private unregisterDraggables(): void {
    if (this.dragManager) {
      for (const gameObject of this.registeredDraggables) {
        this.dragManager.unregisterDraggable(gameObject);
      }
    }
    this.registeredDraggables = [];
    this.handDragData.clear();
    this.boardStackDragData.clear();

  }

  /** Re-apply the current hand and timeline selections after a repaint. */
  private reapplySelection(): void {
    // A board-stack selection is re-applied from its own model after a repaint —
    // the slot outline, the retire rings and the adjacent-target highlights are
    // rebuilt from the same legality seams, never left stale
    // (RISE-0MWJNMYZ4002CK5V, RISE-0MWKLL30H008RCHX). If the stack has left the
    // board (a cascade, an undo) or has **no** destination left, the selection
    // is dropped rather than advertising a gesture the rules would refuse.
    if (this.selectedBoardStack !== null) {
      const slot = this.selectedBoardStack;
      const retirable = this.canSelectRetire(slot);
      const stillSelected =
        stackDepth(this.getState().board, slot, 'player') > 0
        && (this.getBoardStackMoveTargets(slot).length > 0 || retirable);
      if (!stillSelected) {
        this.clearBoardStackSelection();
      } else {
        this.renderer.setBoardStackSelection(slot);
        this.paintTimelineSelection(retirable ? slot : null);
        this.renderer.setBoardSlotHighlights(this.getBoardStackMoveTargets(slot));
      }
    }
    const handSize = this.getState().hand.length;
    const stillValid = this.selection.filter((index) => index < handSize);
    if (stillValid.length !== this.selection.length) {
      this.setSelection(stillValid);
    } else {
      this.renderer.setHandSelection(this.selection, HAND_SELECTION_LIFT);
      // A repaint recreates the slot placeholders, so the selection's highlights
      // are re-applied from the same legality source rather than left stale or
      // cleared (RISE-0MVN2GP71001C6M5 AC2).
      this.highlightDropSlotsForSelection();
      this.repaintCompatibleHandHighlight();
    }
    this.renderer.setHandSelection(this.selection, HAND_SELECTION_LIFT);
    // A repaint recreates the slot placeholders, so the selection's highlights
    // are re-applied from the same legality source rather than left stale or
    // cleared (RISE-0MVN2GP71001C6M5 AC2). A board-stack selection owns the
    // slot highlights, so the hand highlight pass must not overwrite them.
    if (this.selectedBoardStack === null) {
      this.highlightDropSlotsForSelection();
    }
    this.repaintCompatibleHandHighlight();
  }

  /**
   * Replace the pending hand selection, repainting the grouped highlight, the
   * compatible-hand highlight and the legal-slot highlights from the one
   * selection model (parent AC5).
   *
   * Selecting a hand card clears the timeline stack selection, so the two
   * gestures stay mutually exclusive: a pending hand play always owns the board
   * and a selected stack always owns the discard pile
   * (RISE-0MWBX8G3M004PTKD, RISE-0MWKLL30H008RCHX).
   */
  private setSelection(indexes: readonly number[]): void {
    if (indexes.length > 0 && this.selectedBoardStack !== null) {
      this.clearBoardStackSelection();
    }
    this.selection = [...indexes];
    this.uiPhase = this.selection.length > 0 ? 'placing' : 'idle';
    this.renderer.setHandSelection(this.selection, HAND_SELECTION_LIFT);
    this.highlightDropSlotsForSelection();
    this.repaintCompatibleHandHighlight();
  }

  /**
   * Clear the pending hand selection (a successful play, Escape, or the hand
   * repainting under a shorter hand).
   */
  private clearSelection(): void {
    this.selection = [];
    this.uiPhase = 'idle';
    this.renderer.clearHandSelection();
    this.renderer.clearCompatibleHandHighlight();
    // A board-stack selection owns the slot highlights; clearing a hand
    // selection must not wipe them (RISE-0MWJNMYZ4002CK5V).
    if (this.selectedBoardStack === null) {
      this.renderer.clearBoardSlotHighlights();
    }
  }

  /**
   * Paint (or withdraw) the retire affordance through the renderer.
   *
   * Tolerant of a lightweight renderer double that does not implement the
   * retire affordance, exactly like the other optional presentation hooks — the
   * controller's selection stays correct either way. The rings mark the whole
   * stack a retire would remove, so the controller paints them only while the
   * selected stack is retirable (RISE-0MWKLL30H008RCHX).
   */
  private paintTimelineSelection(slotIndex: number | null): void {
    const renderer = this.renderer as unknown as {
      setTimelineSelection?: (slot: number | null) => void;
    };
    renderer.setTimelineSelection?.(slotIndex);
  }

  /**
   * Repaint the hand compatibility highlight from the current selection
   * (RISE-0MWBXAM3N004S0ZJ AC1–AC4).
   *
   * The compatible set is computed from the one selection model by the pure
   * {@link compatibleHandIndexes} rule and handed to the renderer, which owns
   * the painting. Presentation only: placement legality is untouched.
   */
  private repaintCompatibleHandHighlight(): void {
    const pressed = this.selection[this.selection.length - 1];
    const cardId = pressed === undefined ? undefined : this.getState().hand[pressed];
    // A moment is not a placement: it has no compatible figures to co-place, so
    // the co-placement highlight collapses to none (RISE-0MWR1A414003RSF3 AC4).
    if (cardId !== undefined && isMomentId(cardId)) {
      this.renderer.setCompatibleHandHighlight([]);
      return;
    }
    this.renderer.setCompatibleHandHighlight(
      compatibleHandIndexes(this.getState().hand, this.selection),
    );
  }

  /**
   * The hand positions forming the play for a gesture that pressed
   * `handIndex`: the pending selection when the pressed card belongs to it,
   * otherwise just that card.
   */
  private playHandIndexes(handIndex: number): number[] {
    return this.selection.includes(handIndex) ? [...this.selection] : [handIndex];
  }

  /** The play's card ids for a gesture that pressed `spiritId`. */
  private playSpiritIdsFor(spiritId: string): readonly string[] {
    const handIndex = this.getState().hand.indexOf(spiritId);
    if (handIndex < 0) return [spiritId];
    return this.spiritsAt(this.playHandIndexes(handIndex)).map((spirit) => spirit.id);
  }

  /**
   * The discard's card ids for a gesture that pressed `cardId`.
   *
   * Unlike {@link playSpiritIdsFor} this is **type-agnostic**: the hand holds
   * figure ids and moment ids in one array, and a discard may carry either, so
   * the ids come straight from the hand. Resolving through the roster is what
   * made a dragged moment look like an empty batch ("A discard must name at
   * least one card") and refuse the drop zone
   * (RISE-0MWSJOXOJ004S00L AC2).
   */
  private discardIdsFor(cardId: string): readonly string[] {
    const state = this.getState();
    const handIndex = state.hand.indexOf(cardId);
    if (handIndex < 0) return [cardId];
    return this.playHandIndexes(handIndex)
      .map((index) => state.hand[index])
      .filter((id): id is string => id !== undefined);
  }

  /** Resolve hand positions to spirits, skipping anything no longer in hand. */
  private spiritsAt(handIndexes: readonly number[]): Spirit[] {
    const state = this.getState();
    const spirits: Spirit[] = [];
    for (const handIndex of handIndexes) {
      const spiritId = state.hand[handIndex];
      const spirit = spiritId ? this.rosterById.get(spiritId) : undefined;
      if (spirit) spirits.push(spirit);
    }
    return spirits;
  }

  /**
   * The card a discard gesture may discard, resolved by id.
   *
   * A hand holds figure ids **and** moment ids in one array, and the discard
   * escape hatch must cover both: a moment that cannot be placed (it targets a
   * figure already on the board) is exactly the card a player needs to discard,
   * so resolving only roster figures left a moment-heavy hand with no legal
   * action at all (RISE-0MWSJOXOJ004S00L AC1).
   *
   * @returns The roster figure, else the moment card, else `undefined` for an
   * id that resolves to neither (a stale hand entry).
   */
  private discardableCard(cardId: string | undefined): Spirit | MomentCard | undefined {
    if (!cardId) return undefined;
    return this.rosterById.get(cardId) ?? findMomentById(cardId);
  }

  /**
   * Resolve hand positions to discardable cards, skipping anything gone.
   *
   * A stale selection left over from an earlier discard can only resolve to
   * fewer cards than were selected. Both discard paths compare the resolved
   * count against the selection and refuse the whole batch, so a card that has
   * already left the hand is never silently dropped — the stale-selection
   * safety that makes a second discard in the same turn safe
   * (RISE-0MX0HTUAO0023VIJ).
   */
  private discardablesAt(handIndexes: readonly number[]): (Spirit | MomentCard)[] {
    const state = this.getState();
    const cards: (Spirit | MomentCard)[] = [];
    for (const handIndex of handIndexes) {
      const card = this.discardableCard(state.hand[handIndex]);
      if (card) cards.push(card);
    }
    return cards;
  }

  /** The pending selection resolved to discardable cards, in hand order. */
  private selectionDiscardables(): (Spirit | MomentCard)[] {
    return this.discardablesAt(this.selection);
  }

  /** The pending selection resolved to spirits, in hand order. */
  private selectionSpirits(): Spirit[] {
    return this.spiritsAt(this.selection);
  }

  /** Whether the pending selection holds a moment card. */
  private selectionContainsMoment(): boolean {
    const hand = this.getState().hand;
    return this.selection.some((index) => {
      const cardId = hand[index];
      return cardId !== undefined && isMomentId(cardId);
    });
  }

  /**
   * Refuse a play gesture over a selection holding a moment plus anything else.
   *
   * Atomic: one player-facing reason through the rejection choke point, the
   * hand, board and selection untouched — the selection is never silently
   * narrowed to the moment or to the spirits
   * (RISE-0MWR1A414003RSF3 AC4, RISE-0MY63YK7H0082GWW AC3).
   */
  private rejectMixedMomentPlay(): LegalityResult {
    this.animator.rejectPlacement(null, MIXED_MOMENT_PLAY_REASON);
    return illegalAction(MIXED_MOMENT_PLAY_REASON);
  }

  /**
   * The moment id selected in hand, or `null` when the selection is not exactly
   * one moment (RISE-0MWR1A414003RSF3 AC4).
   */
  private selectedMomentId(): string | null {
    if (this.selection.length !== 1) return null;
    const cardId = this.getState().hand[this.selection[0]!];
    return cardId !== undefined && isMomentId(cardId) ? cardId : null;
  }

  /**
   * The board slots a moment in hand may legally be played to, through the
   * shared placement gate: an empty slot in timeline order or the player's own
   * slot; never an enemy-held slot.
   */
  private momentTargetSlots(momentId: string): number[] {
    const state = this.getState();
    const slots: number[] = [];
    for (let slot = 0; slot < state.board.length; slot += 1) {
      if (canPlaceFromHand(state, momentId, slot).legal) slots.push(slot);
    }
    return slots;
  }

  /**
   * Play the selected moment onto a clicked slot as the turn's single action.
   */
  private commitMomentPlayOnSlot(
    momentId: string,
    slotIndex: number,
    dropPoint?: RisingDropPoint,
  ): LegalityResult {
    return this.commitMomentPlay(momentId, slotIndex, dropPoint);
  }

  /**
   * Play a moment from the player's hand onto a board slot as the turn's single
   * action (schema v9).
   *
   * The rules layer owns placement (the character gate on the moment's
   * single-year window, the owner/enemy rule and the one-per-slot cap) and the
   * slot aura; this path is a thin seam around the `play-moment` transition: a
   * rejection is explained verbatim, a legal play is committed as **one**
   * {@link PlayMomentCommand} undo step, recorded in the transcript/live feed,
   * and settled (with its end check) like a placement.
   */
  commitMomentPlay(
    momentId: string,
    slotIndex: number,
    dropPoint?: RisingDropPoint,
  ): LegalityResult {
    const state = this.getState();
    const moment = findMomentById(momentId);
    if (!moment) {
      return illegalAction(`Moment "${momentId}" is not a known moment card.`);
    }
    const played = transition(state, { type: 'play-moment', momentId, slotIndex });
    if (!played.result.legal) {
      this.animator.rejectPlacement(null, played.result.reason);
      return played.result;
    }
    this.clearSelection();
    this.uiPhase = 'idle';
    this.eventLog.momentPlayed(
      state.turn,
      'player',
      momentId,
      moment.title,
      slotIndex,
      momentSignedValueForCard(moment, moment.side),
    );
    // Capture the moment's resting hand position **before** the repaint
    // removes it from the hand, so the flight the command replays starts
    // where the player saw the card (RISE-0MY6NIPGX0072ZSP). A drag release
    // starts at the pointer's drop position instead (RISE-0MY6442S0002MTIK).
    const source =
      dropPoint ?? this.captureHandSource(momentId, state.hand.indexOf(momentId));
    // Settle the round (with its end check) before committing, so the one undo
    // step carries the settled state a redo must restore — never stranding the
    // game in the transient `place` phase.
    const checked = this.applyProgressiveEndCheck(played.state);
    const command = new PlayMomentCommand(
      this,
      state,
      checked.state,
      momentId,
      slotIndex,
      source,
    );
    this.undoRedo.execute(command);
    if (checked.over) {
      this.finishProgressiveGame(checked.state);
    } else {
      this.notifyTurnSettled(checked.state, checked.state.phase);
    }
    return legalAction();
  }

  /** Each pending-selection card's resting hand position, keyed by card id. */
  private selectionSources(): ReadonlyMap<string, { x: number; y: number }> {
    return this.sourcesAt(this.selection);
  }

  /** Each listed hand card's resting hand position, keyed by card id. */
  private sourcesAt(
    handIndexes: readonly number[],
  ): ReadonlyMap<string, { x: number; y: number }> {
    const state = this.getState();
    const sources = new Map<string, { x: number; y: number }>();
    for (const handIndex of handIndexes) {
      const spiritId = state.hand[handIndex];
      const base = this.renderer.handView.getBasePosition(handIndex);
      if (spiritId && base) sources.set(spiritId, base);
    }
    return sources;
  }

  /**
   * Each listed hand card's position in the **drop-time drag fan**, keyed by
   * card id, for a release at `dropPoint` (RISE-0MY6442S0002MTIK).
   *
   * The pressed card sits under the pointer at release; every other selected
   * card is drawn at its fan offset from the pressed card
   * ({@link dragFanOffsets}), the same geometry the drag fan was moved with.
   * So a multi-card landing flight starts at each card's own fan position, not
   * at its old hand seat.
   */
  private dropSourcesAt(
    handIndexes: readonly number[],
    leaderHandIndex: number,
    dropPoint: RisingDropPoint,
  ): ReadonlyMap<string, { x: number; y: number }> {
    const state = this.getState();
    const sources = new Map<string, { x: number; y: number }>();
    const offsets = dragFanOffsets(handIndexes, leaderHandIndex);
    handIndexes.forEach((handIndex, position) => {
      const cardId = state.hand[handIndex];
      const offset = offsets[position];
      if (cardId && offset) {
        sources.set(cardId, {
          x: dropPoint.x + offset.x,
          y: dropPoint.y + offset.y,
        });
      }
    });
    return sources;
  }

  /**
   * Start carrying the pending selection as one drag fan
   * (RISE-0MVSRUFHX004YPO6, parent AC5).
   *
   * A one-card play has no fan: the drag manager already moves the single card
   * and nothing else has to follow. A multi-card play moves **every** selected
   * card with the pressed one, so the player sees the size and shape of the
   * play before release.
   */
  private beginSelectionDrag(handIndex: number, leader: Phaser.GameObjects.GameObject): void {
    this.endSelectionDrag();
    const playIndexes = this.playHandIndexes(handIndex);
    if (playIndexes.length < 2) return;
    const sprites = this.renderer.handView.getSprites();
    const offsets = dragFanOffsets(playIndexes, handIndex);
    const members: DragFanMember[] = [];
    playIndexes.forEach((selectedHandIndex, position) => {
      const sprite = sprites[selectedHandIndex] as
        | (Phaser.GameObjects.GameObject &
            Phaser.GameObjects.Components.Transform &
            Phaser.GameObjects.Components.Depth)
        | undefined;
      const base = this.renderer.handView.getBasePosition(selectedHandIndex);
      const offset = offsets[position];
      if (!sprite || !base || !offset) return;
      members.push({
        target: sprite as unknown as RisingCardTarget,
        from: base,
        offset,
        depth: sprite.depth,
      });
    });
    if (members.length < 2) return;
    // The pressed card is passed **last** so the animator paints it on top of
    // its followers — the card under the pointer stays the card under the
    // fingertip.
    const leaderIndex = members.findIndex((member) => member.target === leader);
    if (leaderIndex >= 0 && leaderIndex !== members.length - 1) {
      const [pressedMember] = members.splice(leaderIndex, 1);
      if (pressedMember) members.push(pressedMember);
    }
    this.dragFan = members;
    const pressedTarget = members[members.length - 1]!.target;
    this.animator.beginDragFan(members, { x: pressedTarget.x, y: pressedTarget.y });
  }

  /** End the drag fan, returning every card to its resting hand position. */
  private endSelectionDrag(): void {
    if (this.dragFan) {
      this.animator.endDragFan(this.dragFan);
    }
    this.dragFan = null;
  }

  /**
   * Whether the drag fan currently held over the timeline straddles two board
   * slots — i.e. the player is aiming the selection at more than one slot.
   *
   * One action lands in **one** slot (parent AC1/AC5), so a fan whose cards
   * cover two cells is refused with {@link MULTI_CARD_ONE_SLOT_REASON} rather
   * than silently choosing the pressed card's slot. A one-card drag never
   * straddles anything (it is the card under the pointer).
   */
  private selectionDragSpansSlots(slotIndex: number): boolean {
    if (!this.dragFan) return false;
    const centres = this.renderer.boardSlots();
    if (centres.length < 2) return false;
    const pitch = centres[1]!.x - centres[0]!.x;
    if (pitch <= 0) return false;
    for (const member of this.dragFan) {
      const landing = Math.round((member.target.x - centres[0]!.x) / pitch);
      const clamped = Math.max(0, Math.min(centres.length - 1, landing));
      if (clamped !== slotIndex) return true;
    }
    return false;
  }

  /** Play container-safe illegal-move feedback on a spirit card. */
  private rejectSpirit(spiritId: string | undefined, reason?: string): void {
    const sprite = spiritId
      ? (this.renderer.findSpiritSprite('hand', spiritId)
        ?? this.renderer.findSpiritSprite('board', spiritId))
      : undefined;
    this.animator.rejectPlacement(
      sprite as unknown as Phaser.GameObjects.Container,
      reason,
    );
  }

  // ── Board conversion helpers ─────────────────────────────

  /**
   * The confirmed-loop board shape over the current per-slot state. Delegates
   * to the pure {@link stateBoardToLoopBoard} (shared with the rules tests).
   */
}
