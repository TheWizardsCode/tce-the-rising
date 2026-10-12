/**
 * TheRisingTurnController -- the interactive layer for 1916: The Rising.
 *
 * This module wires the player's pointer interactions to the pure game logic
 * from F2/F3 and paints the result through the F4 renderer/animator:
 *
 *   - **Spirit Row (market) click** (AC1) — checks Memory affordability via
 *     {@link canMeetSpirit}; an affordable meet spends Memory, moves the spirit
 *     to the hand and opens the conversation overlay; an unaffordable meet
 *     triggers container-safe illegal-move feedback.
 *   - **Hand click** (AC2) — selects a met spirit for placement and switches
 *     the UI into placing mode (selection lift via `HandView.setSelectionLift`).
 *   - **Timeline slot click** (AC3) — validates the placement through
 *     {@link canPlaceFromHand}, animates the card onto the timeline and awards
 *     Insight; the Rising clock holds until the adversary response closes the
 *     round. An illegal slot shakes the card.
 *   - **Market → timeline drag** (AC4) — a drag-and-drop buy-and-place that
 *     runs the identical economy/scoring path as the click flow (never cheaper).
 *   - **Undo/redo** (AC5) — every committed placement is a
 *     {@link PlaceSpiritCommand} on an {@link UndoRedoManager}, so undo returns
 *     the spirit to hand (and rewinds the placement/Insight, never the clock)
 *     and redo reinstates it (re-entering the round loop).
 *   - **Hold** (hand economy) — after the conversation the player may keep the
 *     met spirit in hand instead of placing it ({@link holdSpirit}); the
 *     spirit stays counter-eligible in the current or any later round, and the
 *     spirit turn settles so the round loop starts the adversary turn.
 *   - **Round loop** (F2) — once the spirit turn settles to `idle` the
 *     controller notifies the scene ({@link RisingTurnControllerOptions.onSpiritTurnSettled}),
 *     which auto-starts the adversary turn before the player responds. The
 *     clock is advanced once per round by the pure `respondToAdversary`, and
 *     the end-of-round checkpoint fires after that response.
 *   - **Adversary turn** (F4) — the adversary plays its next card to its own
 *     timeline, the player counters with a spirit or declines, both victory
 *     point totals update and the clock advances, all through the pure F2/F3
 *     APIs ({@link beginAdversaryTurn} / {@link respondToAdversary}). Every
 *     step is recorded on the transcript (`adversary-played`, `counter`,
 *     `wrong-play`, `vp-awarded`) for replay and audit (F5).
 *   - **Per-card counter/decline** (F3) — the player interacts directly with
 *     the adversary card: dragging a hand spirit onto the active adversary row
 *     counters it (with the target highlighted while a valid card is dragged)
 *     and clicking the active adversary card declines. Both routes route
 *     through {@link counterAdversary} / {@link declineAdversary}.
 *
 * The controller is deliberately decoupled from the concrete scene: it takes a
 * `Phaser.Scene`, the renderer, the animator, and state accessors, so a browser
 * test can drive it against the real scene while the pure rules stay testable.
 *
 * @module src/scenes/TheRisingTurnController
 */

import Phaser from 'phaser';
import { UndoRedoManager } from '@core-engine';
import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import { createDragDropManager, type DragDropManager } from '@ui';
import {
  showConversationOverlay,
  type ConversationOverlayHandle,
} from './TheRisingOverlayContent';
import {
  applyPlacement,
  canPlaceFromHand,
  evaluateVpOutcome,
  isSlotLegal,
  type PlacementScore,
} from '../TheRisingRules';
import { transition, type RisingState } from '../TheRisingState';
import {
  beginAdversaryTurn,
  respondToAdversary,
  type AdversaryPlayResult,
  type AdversaryResponseResult,
} from '../TheRisingAdversary';
import {
  canMeetSpirit,
  chooseTestimony,
  conversationOptions,
  holdSpirit as holdSpiritAction,
  meetSpirit,
} from '../TheRisingEconomy';
import { ADVERSARIES, ROSTER, type Adversary, type Spirit, type Testimony } from '../TheRisingContent';
import { RISING_CARD_H, RISING_CARD_W, TheRisingRenderer } from './TheRisingRenderer';
import type { TheRisingAnimator } from './TheRisingAnimator';
import type { TheRisingTranscriptRecorder } from '../TheRisingTranscript';
import { PlaceSpiritCommand } from './TheRisingCommands';

// The turn's undo/redo commands live in a Phaser-free module
// (`TheRisingCommands.ts`) so they can be unit-tested in Node; they are
// re-exported here for callers that referenced them on the controller.
export { PlaceSpiritCommand, AdvanceClockCommand } from './TheRisingCommands';

/** The UI interaction mode (separate from the pure state-machine phase). */
export type RisingUiPhase = 'idle' | 'conversing' | 'placing';

/** Distance (px) a selected hand card is raised out of the hand row. */
export const HAND_SELECTION_LIFT = 20;

// Re-export the overlay depth convention for callers that referenced it here
// before the conversation UI was extracted into TheRisingOverlayContent (F6).
export {
  CONVERSATION_BACKDROP_DEPTH,
  CONVERSATION_BOX_DEPTH,
  CONVERSATION_CONTENT_DEPTH,
} from './TheRisingOverlayContent';

/** Data attached to a draggable Spirit Row card. */
export interface MarketDragData {
  readonly kind: 'market';
  readonly marketIndex: number;
  readonly spiritId: string;
}

/** Data attached to a draggable hand card. */
export interface HandDragData {
  readonly kind: 'hand';
  readonly handIndex: number;
  readonly spiritId: string;
}

/** Any draggable card in the scene. */
export type RisingDragData = MarketDragData | HandDragData;

/**
 * Drop-zone data marking the active adversary counter target.
 *
 * Timeline slots identify themselves with a numeric insertion index; the
 * adversary target uses this tagged object so the hand card's drop handler can
 * tell the two apart.
 */
export interface AdversaryDropTarget {
  readonly kind: 'adversary';
}

/** Drop-zone data attached to any registered drop target. */
export type RisingDropZoneData = number | AdversaryDropTarget;

/** The shared adversary drop-target marker. */
const ADVERSARY_DROP_TARGET: AdversaryDropTarget = { kind: 'adversary' };

/** The live conversation overlay session. */
export interface ConversationSession {
  /** The spirit being conversed with. */
  readonly spirit: Spirit;
  /** The state before the meet (used by Cancel to abort and refund Memory). */
  readonly beforeState: RisingState;
  /** The overlay presentation handle (owns the display objects). */
  readonly overlay: ConversationOverlayHandle;
  /** The testimony chosen this conversation, once selected. */
  testimony: Testimony | null;
}

/** Options accepted by {@link TheRisingTurnController}. */
export interface RisingTurnControllerOptions {
  /** The Phaser scene that owns the board. */
  readonly scene: Phaser.Scene;
  /** The board renderer (market/hand/timeline views). */
  readonly renderer: TheRisingRenderer;
  /** The card animator (deal/place/reject). */
  readonly animator: TheRisingAnimator;
  /** Read the current game state. */
  readonly getState: () => RisingState;
  /** Write a new game state (the scene's `risingState`). */
  readonly setState: (state: RisingState) => void;
  /** HUD container used to parent overlay objects (optional). */
  readonly panel?: Phaser.GameObjects.Container | null;
  /** Called whenever the board reaches a settled state. */
  readonly onStateSettled?: (turn: number, phase: string) => void;
  /**
   * Called after a spirit turn settles (the placement is committed and the
   * phase returns to `idle`). The scene's round loop uses this to start the
   * adversary turn before the player responds.
   */
  readonly onSpiritTurnSettled?: (state: RisingState) => void;
  /**
   * Called once a full round has completed — the player's adversary response
   * has closed the round and advanced the clock. The scene uses this to
   * autosave the end-of-round checkpoint.
   */
  readonly onRoundCompleted?: (state: RisingState) => void;
  /**
   * Called once the victory-point race ends (the clock reaches 1916 and
   * {@link evaluateVpOutcome} resolves a `won`/`lost` outcome). The scene uses
   * this to clear the finished session's checkpoint (AC4). Fired from the
   * game-end finalisation, after the end-of-round autosave, so a finished game
   * is never re-saved after being cleared (AC2).
   */
  readonly onGameEnd?: (state: RisingState) => void;
  /** Optional transcript recorder; every key action is recorded when present. */
  readonly transcript?: TheRisingTranscriptRecorder;
  /** Optional shared undo/redo manager (a fresh one is created by default). */
  readonly undoRedo?: UndoRedoManager;
}

/**
 * Drives every interactive action in 1916: The Rising.
 *
 * Construct once per scene; call {@link attach} to install the input wiring,
 * then the scene's update path (or a test) calls the public `handle*` methods.
 */
export class TheRisingTurnController {
  /** The shared undo/redo history for placements. */
  public readonly undoRedo: UndoRedoManager;

  /** The currently selected hand index, or `null`. */
  public selectedHandIndex: number | null = null;

  /** The current UI interaction mode. */
  public uiPhase: RisingUiPhase = 'idle';

  /** The open conversation overlay, or `null`. */
  public conversation: ConversationSession | null = null;

  private readonly scene: Phaser.Scene;
  private readonly renderer: TheRisingRenderer;
  private readonly animator: TheRisingAnimator;
  private readonly getState: () => RisingState;
  private readonly setState: (state: RisingState) => void;
  private readonly panel: Phaser.GameObjects.Container | null;
  private readonly onStateSettled?: (turn: number, phase: string) => void;
  private readonly onSpiritTurnSettled?: (state: RisingState) => void;
  private readonly onRoundCompleted?: (state: RisingState) => void;
  private readonly onGameEnd?: (state: RisingState) => void;
  private readonly transcript: TheRisingTranscriptRecorder | null;
  private readonly rosterById: ReadonlyMap<string, Spirit>;
  private readonly adversaryById: ReadonlyMap<string, Adversary>;

  private dragManager: DragDropManager | null = null;
  private registeredDraggables: Phaser.GameObjects.Container[] = [];
  private timelineSlots: Phaser.GameObjects.Zone[] = [];
  private adversaryDropZone: Phaser.GameObjects.Zone | null = null;
  private gestureDragged = false;
  private attached = false;

  constructor(options: RisingTurnControllerOptions) {
    this.scene = options.scene;
    this.renderer = options.renderer;
    this.animator = options.animator;
    this.getState = options.getState;
    this.setState = options.setState;
    this.panel = options.panel ?? null;
    this.onStateSettled = options.onStateSettled;
    this.onSpiritTurnSettled = options.onSpiritTurnSettled;
    this.onRoundCompleted = options.onRoundCompleted;
    this.onGameEnd = options.onGameEnd;
    this.transcript = options.transcript ?? null;
    this.undoRedo = options.undoRedo ?? new UndoRedoManager();
    this.rosterById = new Map(ROSTER.spirits.map((spirit) => [spirit.id, spirit]));
    this.adversaryById = new Map(ADVERSARIES.map((adversary) => [adversary.id, adversary]));
  }

  // ── Lifecycle ───────────────────────────────────────────

  /**
   * Install the input wiring: selection lift, drag-and-drop manager, card
   * pointer handlers and the timeline drop/click slots.
   *
   * Idempotent — a second call is a no-op.
   */
  attach(): void {
    if (this.attached) return;
    this.attached = true;

    this.renderer.handView.setSelectionLift(HAND_SELECTION_LIFT);

    this.dragManager = createDragDropManager({
      scene: this.scene,
      dragDistanceThreshold: 5,
      onDragStart: (payload) => {
        this.gestureDragged = true;
        const data = payload.data as RisingDragData | undefined;
        this.renderer.setTimelineSlotHighlights(
          data ? this.getValidDropSlots(data) : [],
        );
        // The adversary counter target is highlighted alongside the legal
        // timeline slots while a card that can counter it is dragged.
        this.renderer.setAdversaryTargetHighlight(
          data ? this.canCounterAdversary(data) : false,
        );
      },
      onDragEnd: () => {
        // Clear the valid-drop highlight on both a successful drop and a
        // cancelled/illegal drag release (RISE-0MV2T1G9P004DOYF AC5).
        this.renderer.clearTimelineSlotHighlights();
        this.renderer.clearAdversaryTargetHighlight();
      },
      onIllegal: (payload) => {
        const data = payload.data as RisingDragData | undefined;
        if (data?.spiritId) {
          this.rejectSpirit(data.spiritId);
        }
      },
    });

    this.refresh();
  }

  /** Remove all input wiring and overlay objects. Never throws. */
  destroy(): void {
    this.closeConversation(false);
    this.clearAdversaryDropZone();
    this.unregisterDraggables();
    this.clearTimelineSlots();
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
    this.rebuildTimelineSlots();
    this.rebuildAdversaryDropZone();
    this.wireCardInteractivity();
    this.reapplySelection();
  }

  /**
   * Apply a new state to the board.
   *
   * The renderer rebuilds its sprites, so the drag/drop registrations and the
   * timeline slot zones are re-installed around the repaint.
   */
  applyState(state: RisingState): void {
    this.setState(state);
    this.refresh();
    this.onStateSettled?.(state.turn, state.phase);
  }

  /**
   * Apply a state that only affects the HUD (e.g. the end-of-turn clock
   * advance) without rebuilding the card rows, so an in-flight placement
   * animation is not destroyed.
   */
  applyStateHudOnly(state: RisingState): void {
    this.setState(state);
    this.renderer.setState(state);
    this.renderer.refreshHud();
    this.onStateSettled?.(state.turn, state.phase);
  }

  /** Animate a just-placed spirit from `source` to its timeline resting spot. */
  animatePlacement(spiritId: string, source: { x: number; y: number } | undefined): void {
    const sprite = this.renderer.findSpiritSprite('timeline', spiritId);
    if (!sprite) return;
    const destination = { x: sprite.x, y: sprite.y };
    if (source) {
      sprite.x = source.x;
      sprite.y = source.y;
    }
    this.animator.placeOnTimeline({
      target: sprite as unknown as Phaser.GameObjects.Container,
      destination,
    });
  }

  /** Animate a spirit being dealt from the Spirit Row into the hand. */
  animateDeal(spiritId: string, source: { x: number; y: number } | undefined): void {
    const sprite = this.renderer.findSpiritSprite('hand', spiritId);
    if (!sprite) return;
    const destination = { x: sprite.x, y: sprite.y };
    if (source) {
      sprite.x = source.x;
      sprite.y = source.y;
    }
    this.animator.dealFromMarket({
      target: sprite as unknown as Phaser.GameObjects.Container,
      source: source ?? destination,
      destination,
    });
  }

  // ── Market interaction (AC1) ────────────────────────────

  /**
   * Handle a click on a Spirit Row card.
   *
   * Affordable → spend Memory, move the spirit to hand, open the conversation
   * overlay. Unaffordable → container-safe illegal-move feedback.
   */
  handleMarketCardClick(marketIndex: number): LegalityResult {
    const state = this.getState();
    const spiritId = state.spiritRow[marketIndex];
    if (!spiritId) {
      return illegalAction(`No spirit at Spirit Row slot ${marketIndex}.`);
    }
    const spirit = this.rosterById.get(spiritId);
    if (!spirit) {
      return illegalAction(`Unknown spirit "${spiritId}".`);
    }
    if (this.uiPhase !== 'idle' || state.phase !== 'idle') {
      return illegalAction('A spirit is already being met.');
    }

    const meet = meetSpirit(state, spirit.id);
    if (!meet.result.legal) {
      this.rejectSpirit(spirit.id);
      return meet.result;
    }
    const talking = transition(meet.state, { type: 'begin-conversation' });
    if (!talking.result.legal) {
      this.rejectSpirit(spirit.id);
      return talking.result;
    }

    const sourceSprite = this.renderer.findSpiritSprite('market', spirit.id);
    const source = sourceSprite ? { x: sourceSprite.x, y: sourceSprite.y } : undefined;

    this.applyState(talking.state);
    this.animateDeal(spirit.id, source);
    this.transcript?.recordSpiritMet(
      state.turn,
      spirit.id,
      spirit.name,
      meet.cost,
      talking.state.memory,
    );
    this.openConversation(spirit, state);
    return legalAction();
  }

  // ── Conversation bridge (AC1; the overlay UI lives in F6) ─

  /**
   * Open the conversation overlay for a freshly met spirit.
   *
   * The presentation is delegated to {@link showConversationOverlay} in
   * `TheRisingOverlayContent.ts`: it renders the spirit name, introduction and
   * deterministic questions, parents every object into the HUD container, and
   * owns the depth/overlay-object conventions. This controller remains the
   * single source of truth — question choices are routed back through
   * {@link handleConversationChoice}, and Cancel/Continue route back through
   * {@link cancelConversation}/{@link closeConversation}.
   */
  openConversation(spirit: Spirit, beforeState: RisingState): void {
    this.closeConversation(false);
    this.uiPhase = 'conversing';

    const questions = conversationOptions(this.getState(), spirit.id);
    const overlay = showConversationOverlay({
      scene: this.scene,
      layout: this.renderer.getLayout(),
      spirit,
      questions,
      panel: this.panel,
      reducedMotion: this.animator.reducedMotion,
      onChoose: (optionIndex) => {
        this.handleConversationChoice(optionIndex);
      },
      onCancel: () => {
        this.cancelConversation();
      },
    });

    this.conversation = {
      spirit,
      beforeState,
      overlay,
      testimony: null,
    };
  }

  /**
   * Handle a question choice: award the testimony's Insight through the pure
   * economy module, then reveal the testimony and offer a Continue button.
   */
  handleConversationChoice(optionIndex: number): LegalityResult {
    const session = this.conversation;
    if (!session) {
      return illegalAction('No conversation is open.');
    }
    if (session.testimony) {
      return illegalAction('A testimony has already been chosen.');
    }
    const choice = chooseTestimony(this.getState(), optionIndex);
    if (!choice.result.legal || !choice.testimony) {
      return choice.result;
    }
    session.testimony = choice.testimony;

    this.transcript?.recordQuestionChosen(
      this.getState().turn,
      session.spirit.id,
      optionIndex,
      choice.testimonyIndex ?? -1,
      choice.testimony.question,
      choice.insightAwarded,
    );

    // Rebuild the board (Insight changed, phase → placing) but keep the
    // overlay open so the testimony can be revealed. The reveal offers
    // Continue (place) and Hold (keep in hand).
    this.applyState(choice.state);
    session.overlay.reveal(
      choice.testimony,
      choice.insightAwarded,
      () => {
        this.closeConversation(true);
      },
      () => {
        this.holdSpirit();
      },
    );
    return legalAction();
  }

  /**
   * Hold the met spirit in hand instead of placing it.
   *
   * Ends the spirit turn without a {@link PlaceSpiritCommand}: the spirit stays
   * in `hand` (counter-eligible now or in any later round), the timeline and
   * Insight are untouched and the active spirit/testimony are cleared. The
   * round loop is notified so the adversary turn starts automatically.
   *
   * Unlike a placement this is not undoable: it makes no timeline change, so
   * there is nothing to reverse (a fully undoable hold is a follow-up).
   */
  holdSpirit(): LegalityResult {
    const held = holdSpiritAction(this.getState());
    if (!held.result.legal) {
      return held.result;
    }
    // Dismiss the reveal panel when Hold was chosen from the conversation (a
    // no-op in board placing mode).
    this.closeConversation(false);
    this.selectedHandIndex = null;
    this.uiPhase = 'idle';
    this.applyState(held.state);
    this.onSpiritTurnSettled?.(held.state);
    return legalAction();
  }

  /**
   * Close the open conversation.
   *
   * @param toPlacing When true the UI moves into placing mode (a testimony was
   *                  chosen); when false the board simply returns to idle.
   */
  closeConversation(toPlacing: boolean): void {
    if (!this.conversation) {
      if (toPlacing) this.uiPhase = 'placing';
      return;
    }
    this.conversation.overlay.dismiss();
    this.conversation = null;
    this.uiPhase = toPlacing ? 'placing' : 'idle';
  }

  /**
   * Abort the conversation entirely: refund the meet's Memory and return the
   * spirit to the Spirit Row, leaving the board as it was before the click.
   */
  cancelConversation(): void {
    const session = this.conversation;
    if (!session) return;
    session.overlay.dismiss();
    this.conversation = null;
    this.uiPhase = 'idle';
    this.applyState(session.beforeState);
  }

  // ── Hand interaction (AC2) ──────────────────────────────

  /**
   * Select a hand card for placement and switch the UI into placing mode.
   */
  handleHandCardClick(handIndex: number): LegalityResult {
    const state = this.getState();
    if (handIndex < 0 || handIndex >= state.hand.length) {
      return illegalAction(`No card at hand slot ${handIndex}.`);
    }
    this.selectedHandIndex = handIndex;
    this.uiPhase = 'placing';
    this.renderer.handView.setSelectionLift(HAND_SELECTION_LIFT);
    this.renderer.handView.setSelected(handIndex);
    return legalAction();
  }

  // ── Timeline placement (AC3) ────────────────────────────

  /**
   * Place the selected hand card at a timeline slot.
   *
   * Validated through {@link canPlaceFromHand}; a legal placement animates the
   * card, awards Insight and ends the spirit turn (the clock holds until the
   * adversary response); an illegal one shakes the card and leaves the
   * timeline untouched.
   */
  handleTimelineSlotClick(slotIndex: number): LegalityResult {
    const state = this.getState();
    if (this.selectedHandIndex === null) {
      return illegalAction('Select a card in hand before placing.');
    }
    const spiritId = state.hand[this.selectedHandIndex];
    if (!spiritId) {
      return illegalAction('The selected hand card is no longer available.');
    }
    const spirit = this.rosterById.get(spiritId);
    if (!spirit) {
      return illegalAction(`Unknown spirit "${spiritId}".`);
    }
    const source = this.renderer.handView.getBasePosition(this.selectedHandIndex);
    return this.commitPlacement(spirit, slotIndex, source);
  }

  /**
   * Buy-and-place: drag a Spirit Row card directly onto a timeline slot.
   *
   * Runs the identical meet → converse → place → end-spirit-turn path as the
   * click flow (the clock still holds until the adversary response), so the
   * drag is priced identically (never cheaper).
   */
  handleMarketDrop(spiritId: string, slotIndex: number): LegalityResult {
    const state = this.getState();
    const spirit = this.rosterById.get(spiritId);
    if (!spirit) {
      return illegalAction(`Unknown spirit "${spiritId}".`);
    }
    const meet = canMeetSpirit(state, spirit);
    if (!meet.legal) {
      this.rejectSpirit(spiritId);
      return meet;
    }
    if (!isSlotLegal(state.timeline, spirit.dateRange.from, slotIndex)) {
      this.rejectSpirit(spiritId);
      return illegalAction(`Slot ${slotIndex} breaks the timeline's chronological order.`);
    }

    const srcSprite = this.renderer.findSpiritSprite('market', spiritId);
    const source = srcSprite ? { x: srcSprite.x, y: srcSprite.y } : undefined;

    const met = meetSpirit(state, spirit.id);
    if (!met.result.legal) {
      this.rejectSpirit(spiritId);
      return met.result;
    }
    const talking = transition(met.state, { type: 'begin-conversation' });
    if (!talking.result.legal) {
      this.rejectSpirit(spiritId);
      return talking.result;
    }
    const choice = chooseTestimony(talking.state, 0);
    if (!choice.result.legal) {
      this.rejectSpirit(spiritId);
      return choice.result;
    }
    const placed = applyPlacement(choice.state, spirit, slotIndex);
    if (!placed.result.legal || !placed.score) {
      this.rejectSpirit(spiritId);
      return placed.result;
    }
    const ended = transition(placed.state, { type: 'end-turn' });
    const after = ended.result.legal ? ended.state : placed.state;

    this.transcript?.recordSpiritMet(state.turn, spirit.id, spirit.name, met.cost, met.state.memory);
    this.transcript?.recordQuestionChosen(
      state.turn,
      spirit.id,
      0,
      choice.testimonyIndex ?? -1,
      choice.testimony?.question ?? '',
      choice.insightAwarded,
    );
    this.commitTurn(state, placed.state, after, spirit.id, placed.score, source);
    return legalAction();
  }

  /**
   * Place a dragged hand card at a timeline slot.
   *
   * The hand card is already met, so only the placement applies — the drag is
   * the same placement the click flow performs, and the same pricing (no
   * extra Memory). The clock holds until the adversary response.
   */
  handleHandDrop(handIndex: number, slotIndex: number): LegalityResult {
    const state = this.getState();
    const spiritId = state.hand[handIndex];
    if (!spiritId) {
      return illegalAction(`No card at hand slot ${handIndex}.`);
    }
    const spirit = this.rosterById.get(spiritId);
    if (!spirit) {
      return illegalAction(`Unknown spirit "${spiritId}".`);
    }
    this.selectedHandIndex = handIndex;
    const source = this.renderer.handView.getBasePosition(handIndex);
    return this.commitPlacement(spirit, slotIndex, source);
  }

  // ── Adversary turn (F4) ─────────────────────────────────

  /**
   * Begin the adversary turn: the adversary plays its next card to its own
   * timeline (accruing `strength` victory points) and enters the
   * `adversary-turn` phase, awaiting the player's response.
   *
   * The player then counters with a spirit ({@link counterAdversary}) or
   * declines ({@link declineAdversary}). Reuses the pure F3
   * {@link beginAdversaryTurn}; an illegal play (wrong phase, empty deck)
   * leaves the state untouched and returns its structured result.
   */
  startAdversaryTurn(): AdversaryPlayResult {
    const result = beginAdversaryTurn(this.getState());
    if (!result.result.legal) {
      return result;
    }
    this.applyState(result.state);
    this.popAdversaryPlayVp(result);
    this.recordAdversaryPlay(result);
    return result;
  }

  /**
   * Counter the active adversary with a spirit.
   *
   * Resolved through the pure F3 {@link respondToAdversary}: a correct counter
   * awards the player victory points and consumes the spirit; a wrong play
   * discards it to the Clouded pile and awards the adversary victory points.
   * Either way the round closes and the clock advances one decade-band.
   */
  counterAdversary(spiritId: string): AdversaryResponseResult {
    return this.resolveAdversaryResponse(spiritId);
  }

  /**
   * Decline to counter the active adversary, spending no spirit.
   *
   * The round still closes and the clock advances (the documented no-legal-
   * counter fallback).
   */
  declineAdversary(): AdversaryResponseResult {
    return this.resolveAdversaryResponse(null);
  }

  /**
   * Whether the dragged card may be dropped on the active adversary card to
   * counter it.
   *
   * A counter requires a spirit that is **in hand** during the
   * `adversary-turn` phase. Shared by the adversary drop zone's `canAccept`
   * and the drag-start target highlight, so the highlighted target is always
   * exactly what a release would accept (RISE-0MV5DTS3H009L4Y0).
   */
  canCounterAdversary(data: RisingDragData): boolean {
    if (data.kind !== 'hand') return false;
    const state = this.getState();
    return state.phase === 'adversary-turn'
      && state.activeAdversaryId !== null
      && state.hand.includes(data.spiritId);
  }

  /**
   * Counter the active adversary with a spirit dragged onto its card.
   *
   * Container-safe: an illegal drop (wrong phase, or a spirit not in hand) is
   * rejected with illegal-move feedback and leaves the state untouched. A
   * legal drop runs the identical pure path as {@link counterAdversary}.
   */
  handleAdversaryDrop(spiritId: string): AdversaryResponseResult {
    const state = this.getState();
    if (state.phase !== 'adversary-turn' || !state.hand.includes(spiritId)) {
      this.rejectSpirit(spiritId);
    }
    return this.counterAdversary(spiritId);
  }

  /**
   * Decline the active adversary by clicking its card.
   *
   * Only the active adversary card responds; a click on any other card (or
   * outside the `adversary-turn` phase) is a no-op that leaves the state
   * untouched.
   */
  handleAdversaryCardClick(adversaryId: string): LegalityResult {
    const state = this.getState();
    if (state.phase !== 'adversary-turn' || state.activeAdversaryId !== adversaryId) {
      return illegalAction('Only the active adversary can be declined.');
    }
    return this.declineAdversary().result;
  }

  /**
   * Resolve the player's adversary response and paint the resulting feedback.
   *
   * Shared by {@link counterAdversary} and {@link declineAdversary} so the
   * counter and decline paths use the identical pure API and feedback.
   */
  private resolveAdversaryResponse(spiritId: string | null): AdversaryResponseResult {
    const turn = this.getState().turn;
    const result = respondToAdversary(this.getState(), spiritId);
    if (!result.result.legal) {
      return result;
    }
    this.applyState(result.state);
    this.popAdversaryResponseFeedback(result);
    this.recordAdversaryResponse(turn, result);
    // The round is complete: autosave the checkpoint and finalize the
    // session when the response has driven the clock to its final year.
    this.onRoundCompleted?.(result.state);
    this.maybeRecordGameEnd(result.state);
    return result;
  }

  /** Record the adversary's own play and the victory points it gains. */
  private recordAdversaryPlay(result: AdversaryPlayResult): void {
    if (!this.transcript || result.adversaryId === null) return;
    const state = this.getState();
    const adversary = this.adversaryById.get(result.adversaryId);
    this.transcript.recordAdversaryPlayed(
      state.turn,
      result.adversaryId,
      adversary?.name ?? result.adversaryId,
      adversary?.strength ?? 0,
      result.adversaryVpGained,
      state.adversaryVp,
      state.adversaryTimeline.length,
      state.clock,
    );
    if (result.adversaryVpGained > 0) {
      this.transcript.recordVpAwarded(
        state.turn,
        'adversary',
        result.adversaryVpGained,
        state.playerVp,
        state.adversaryVp,
        'adversary-play',
        state.clock,
      );
    }
  }

  /**
   * Record the player's response to the active adversary and the completed
   * round: a `counter`/`wrong-play` plus its `vp-awarded` event, then the
   * end-of-round `clock-advanced` milestone.
   */
  private recordAdversaryResponse(turn: number, result: AdversaryResponseResult): void {
    if (!this.transcript) return;
    const state = this.getState();
    const resolution = result.resolution;
    if (resolution && !result.declined) {
      const spirit = this.rosterById.get(resolution.spiritId);
      const spiritName = spirit?.name ?? resolution.spiritId;
      if (resolution.correct) {
        this.transcript.recordCounter(
          turn,
          resolution.spiritId,
          spiritName,
          resolution.adversaryId,
          resolution.kind as 'exact-pair' | 'overlap',
          resolution.strength,
          resolution.pairBonus,
          result.playerVpAwarded,
          state.playerVp,
          state.clock,
        );
        this.transcript.recordVpAwarded(
          turn,
          'player',
          result.playerVpAwarded,
          state.playerVp,
          state.adversaryVp,
          'counter',
          state.clock,
        );
      } else {
        this.transcript.recordWrongPlay(
          turn,
          resolution.spiritId,
          spiritName,
          resolution.adversaryId,
          resolution.strength,
          result.adversaryVpAwarded,
          state.adversaryVp,
          state.clock,
        );
        this.transcript.recordVpAwarded(
          turn,
          'adversary',
          result.adversaryVpAwarded,
          state.playerVp,
          state.adversaryVp,
          'wrong-play',
          state.clock,
        );
      }
    }
    if (result.clock) {
      this.transcript.recordClockAdvanced(
        turn,
        result.clock.previousYear,
        result.clock.newYear,
        result.clock.step,
      );
    }
  }

  /** Pop the victory points the adversary gained by playing its own card. */
  private popAdversaryPlayVp(result: AdversaryPlayResult): void {
    if (result.adversaryId === null || result.adversaryVpGained <= 0) return;
    const sprite = this.renderer.findAdversarySprite(result.adversaryId);
    const at = sprite
      ? { x: sprite.x, y: sprite.y - RISING_CARD_H / 2 - 12 }
      : { x: this.renderer.adversaryVpText.x, y: this.renderer.adversaryVpText.y + 18 };
    this.animator.popVp(result.adversaryVpGained, 'adversary', at);
  }

  /** Pop the player/adversary VP deltas and the clock advance for a response. */
  private popAdversaryResponseFeedback(result: AdversaryResponseResult): void {
    if (result.playerVpAwarded > 0) {
      this.animator.popVp(result.playerVpAwarded, 'player', {
        x: this.renderer.playerVpText.x,
        y: this.renderer.playerVpText.y + 18,
      });
    }
    if (result.adversaryVpAwarded > 0) {
      this.animator.popVp(result.adversaryVpAwarded, 'adversary', {
        x: this.renderer.adversaryVpText.x,
        y: this.renderer.adversaryVpText.y + 18,
      });
    }
    if (result.clock) {
      this.animator.popClockAdvance(result.clock.newYear, {
        x: this.renderer.clockText.x,
        y: this.renderer.clockText.y + 18,
      });
    }
  }

  /**
   * Validate and commit a placement, then end the spirit turn.
   *
   * The placement is wrapped in a {@link PlaceSpiritCommand} so it participates
   * in the undo/redo history (the clock is not part of the command).
   */
  private commitPlacement(
    spirit: Spirit,
    slotIndex: number,
    source: { x: number; y: number } | undefined,
  ): LegalityResult {
    const state = this.getState();
    const legality = canPlaceFromHand(state, spirit.id, slotIndex);
    if (!legality.legal) {
      this.transcript?.recordPlacementAttempted(
        state.turn, spirit.id, slotIndex, false, legality.reason,
      );
      this.rejectSpirit(spirit.id);
      return legality;
    }

    const placed = applyPlacement(state, spirit, slotIndex);
    if (!placed.result.legal) {
      this.transcript?.recordPlacementAttempted(
        state.turn, spirit.id, slotIndex, false, placed.result.reason,
      );
      this.rejectSpirit(spirit.id);
      return placed.result;
    }
    if (!placed.score) {
      this.rejectSpirit(spirit.id);
      return placed.result;
    }
    const ended = transition(placed.state, { type: 'end-turn' });
    const after = ended.result.legal ? ended.state : placed.state;

    this.commitTurn(state, placed.state, after, spirit.id, placed.score, source);
    return legalAction();
  }

  /**
   * Commit a spirit turn: the placement is the single undo step (a
   * {@link PlaceSpiritCommand}). Records the transcript events, plays the
   * Insight feedback, then notifies the scene's round loop so the adversary
   * turn can start before the player responds. The clock does **not** move
   * here — the pure `respondToAdversary` advances it once when the round ends.
   */
  private commitTurn(
    before: RisingState,
    placed: RisingState,
    after: RisingState,
    spiritId: string,
    score: PlacementScore,
    source: { x: number; y: number } | undefined,
  ): void {
    const turn = before.turn;
    const slotIndex = placed.timeline.findIndex((entry) => entry.spiritId === spiritId);

    // Clear the hand selection before the command repaints the board, so the
    // re-apply-selection pass does not resurrect a placed card.
    this.selectedHandIndex = null;
    this.uiPhase = 'idle';

    this.undoRedo.execute(new PlaceSpiritCommand(this, before, after, spiritId, source));

    this.transcript?.recordPlacementAttempted(turn, spiritId, slotIndex, true);
    this.transcript?.recordInsightAwarded(
      turn,
      spiritId,
      score.base,
      score.eraBonus,
      score.total,
      placed.insight,
      score.completedEraId,
    );

    const sprite = this.renderer.findSpiritSprite('timeline', spiritId);
    if (sprite) {
      this.animator.popInsight(score.total, {
        x: sprite.x,
        y: sprite.y - RISING_CARD_H / 2 - 12,
      });
    }

    this.onSpiritTurnSettled?.(after);
  }

  /**
   * Record and finalize the transcript when the victory-point race ends.
   *
   * The session ends only when the Rising clock reaches 1916: the race outcome
   * is resolved through {@link evaluateVpOutcome}, so the retired
   * timeline-completion / Insight-target and Memory-depletion conditions can no
   * longer end a session. A tie is a player win, so only an outright loss plays
   * the loss sting.
   */
  private maybeRecordGameEnd(state: RisingState): void {
    if (!this.transcript) return;
    const evaluation = evaluateVpOutcome(
      { playerVp: state.playerVp, adversaryVp: state.adversaryVp },
      state.clock,
    );
    if (evaluation.outcome === 'in-progress') return;
    this.transcript.recordGameEnd(state);
    this.transcript.finalize(this.transcript.buildResult(state));
    this.animator.playGameResult(evaluation.outcome === 'lost' ? 'lost' : 'won');
    // The finished session's checkpoint is cleared last, after the
    // end-of-round autosave that already ran from `applyState`, so a finished
    // game is never re-saved after being cleared (AC2/AC4).
    this.onGameEnd?.(state);
  }

  // ── Undo / redo (AC5) ───────────────────────────────────

  /** Undo the most recent placement. Returns false when nothing to undo. */
  undo(): boolean {
    if (!this.undoRedo.canUndo()) return false;
    this.undoRedo.undo();
    this.selectedHandIndex = null;
    this.uiPhase = 'idle';
    return true;
  }

  /** Redo the most recently undone placement. Returns false when empty. */
  redo(): boolean {
    if (!this.undoRedo.canRedo()) return false;
    this.undoRedo.redo();
    // A redone placement ends the spirit turn, so re-enter the round loop.
    if (this.getState().phase === 'idle') {
      this.onSpiritTurnSettled?.(this.getState());
    }
    return true;
  }

  // ── Internals ───────────────────────────────────────────

  /** Wire per-sprite pointer handlers for the market row and the hand. */
  private wireCardInteractivity(): void {
    const state = this.getState();

    this.renderer.marketView.getSprites().forEach((sprite, index) => {
      const gameObject = sprite as Phaser.GameObjects.Container;
      const spiritId = state.spiritRow[index];
      if (!spiritId) return;
      const data: MarketDragData = { kind: 'market', marketIndex: index, spiritId };

      gameObject.on('pointerdown', () => {
        this.gestureDragged = false;
      });
      gameObject.on('pointerup', () => {
        if (this.gestureDragged) {
          this.gestureDragged = false;
          return;
        }
        this.handleMarketCardClick(index);
      });

      if (this.dragManager) {
        this.dragManager.registerDraggable({
          gameObject,
          data,
          canPickUp: (payload) => {
            const dragged = payload.data as MarketDragData | undefined;
            return dragged ? canMeetSpirit(this.getState(), dragged.spiritId).legal : false;
          },
          onDrop: (payload) => {
            const dragged = payload.data as MarketDragData | undefined;
            const slot = payload.zoneData;
            if (dragged && typeof slot === 'number') {
              this.handleMarketDrop(dragged.spiritId, slot);
            }
          },
        });
        this.registeredDraggables.push(gameObject);
      }
    });

    this.renderer.handView.getSprites().forEach((sprite, index) => {
      const gameObject = sprite as Phaser.GameObjects.Container;
      const spiritId = state.hand[index];
      if (!spiritId) return;
      const data: HandDragData = { kind: 'hand', handIndex: index, spiritId };

      gameObject.on('pointerdown', () => {
        this.gestureDragged = false;
      });
      gameObject.on('pointerup', () => {
        if (this.gestureDragged) {
          this.gestureDragged = false;
          return;
        }
        this.handleHandCardClick(index);
      });

      if (this.dragManager) {
        this.dragManager.registerDraggable({
          gameObject,
          data,
          canPickUp: (payload) => {
            const dragged = payload.data as HandDragData | undefined;
            return dragged ? this.getState().hand.includes(dragged.spiritId) : false;
          },
          onDrop: (payload) => {
            const dragged = payload.data as HandDragData | undefined;
            if (!dragged) return;
            const zone = payload.zoneData as RisingDropZoneData | undefined;
            if (zone && typeof zone === 'object' && zone.kind === 'adversary') {
              this.handleAdversaryDrop(dragged.spiritId);
              return;
            }
            if (typeof zone === 'number') {
              this.handleHandDrop(dragged.handIndex, zone);
            }
          },
        });
        this.registeredDraggables.push(gameObject);
      }
    });
  }

  /** Rebuild the interactive timeline slot zones for the current timeline. */
  private rebuildTimelineSlots(): void {
    this.clearTimelineSlots();
    const count = this.getState().timeline.length;
    for (let slot = 0; slot <= count; slot += 1) {
      const position = this.renderer.timelineView.getInsertionPosition(slot);
      const zone = this.scene.add.zone(position.x, position.y, RISING_CARD_W, RISING_CARD_H);
      zone.setRectangleDropZone(RISING_CARD_W, RISING_CARD_H);
      zone.setName(`timeline-slot-${slot}`);
      zone.on('pointerdown', () => this.handleTimelineSlotClick(slot));

      this.dragManager?.registerDropZone({
        zone,
        data: slot,
        canAccept: (payload) => {
          const dragged = payload.data as RisingDragData | undefined;
          if (!dragged) return false;
          return dragged.kind === 'market'
            ? this.canAcceptDrop(dragged.spiritId, slot)
            : this.canAcceptHandDrop(dragged.spiritId, slot);
        },
      });
      this.timelineSlots.push(zone);
    }
  }

  /** Whether a dragged Spirit Row card may be dropped at a timeline slot. */
  private canAcceptDrop(spiritId: string, slotIndex: number): boolean {
    const spirit = this.rosterById.get(spiritId);
    if (!spirit) return false;
    const state = this.getState();
    if (!canMeetSpirit(state, spirit).legal) return false;
    return isSlotLegal(state.timeline, spirit.dateRange.from, slotIndex);
  }

  /** Whether a dragged hand card may be dropped at a timeline slot. */
  private canAcceptHandDrop(spiritId: string, slotIndex: number): boolean {
    const state = this.getState();
    if (state.phase !== 'placing' || state.activeSpiritId !== spiritId) return false;
    return canPlaceFromHand(state, spiritId, slotIndex).legal;
  }

  /**
   * The timeline slots that would legally accept the dragged card.
   *
   * Shared by the drag-start highlight and by tests: it reuses the exact
   * `canAccept` validations the drop zones use, so the highlighted set is
   * always the set a release would accept — `isSlotLegal` (plus affordability)
   * for a Spirit Row card and `canPlaceFromHand` for a hand card
   * (RISE-0MV2T1G9P004DOYF AC5).
   */
  getValidDropSlots(data: RisingDragData): number[] {
    const count = this.getState().timeline.length;
    const slots: number[] = [];
    for (let slot = 0; slot <= count; slot += 1) {
      const legal = data.kind === 'market'
        ? this.canAcceptDrop(data.spiritId, slot)
        : this.canAcceptHandDrop(data.spiritId, slot);
      if (legal) slots.push(slot);
    }
    return slots;
  }

  /** Destroy and unregister the current timeline slot zones. */
  private clearTimelineSlots(): void {
    for (const zone of this.timelineSlots) {
      this.dragManager?.unregisterDropZone(zone);
      zone.destroy();
    }
    this.timelineSlots = [];
  }

  /**
   * Rebuild the adversary counter target for the active adversary.
   *
   * The drop zone is a card-sized zone centred on the active adversary's
   * rendered sprite, and is only registered during the `adversary-turn` phase
   * (AC: "only active during the `adversary-turn` phase"). Its `canAccept`
   * reuses {@link canCounterAdversary}, so the target accepts exactly the
   * spirits in hand the highlight advertises.
   */
  private rebuildAdversaryDropZone(): void {
    this.clearAdversaryDropZone();
    const state = this.getState();
    const activeId = state.activeAdversaryId;
    if (state.phase !== 'adversary-turn' || !activeId) return;
    const sprite = this.renderer.findAdversarySprite(activeId);
    if (!sprite) return;

    const zone = this.scene.add.zone(sprite.x, sprite.y, RISING_CARD_W, RISING_CARD_H);
    zone.setRectangleDropZone(RISING_CARD_W, RISING_CARD_H);
    zone.setName('adversary-drop-zone');
    // Clicking the card (via its drop zone, which sits over it) declines the
    // round; a drag that releases over the card is handled by the drop path.
    zone.on('pointerdown', () => {
      this.gestureDragged = false;
    });
    zone.on('pointerup', () => {
      if (this.gestureDragged) {
        this.gestureDragged = false;
        return;
      }
      this.handleAdversaryCardClick(activeId);
    });
    this.dragManager?.registerDropZone({
      zone,
      data: ADVERSARY_DROP_TARGET,
      canAccept: (payload) => {
        const dragged = payload.data as RisingDragData | undefined;
        return dragged ? this.canCounterAdversary(dragged) : false;
      },
    });
    this.adversaryDropZone = zone;
  }

  /** Destroy and unregister the adversary counter drop zone. */
  private clearAdversaryDropZone(): void {
    if (!this.adversaryDropZone) return;
    this.dragManager?.unregisterDropZone(this.adversaryDropZone);
    this.adversaryDropZone.destroy();
    this.adversaryDropZone = null;
  }

  /** Unregister every draggable market card (call before a renderer rebuild). */
  private unregisterDraggables(): void {
    if (!this.dragManager) return;
    for (const gameObject of this.registeredDraggables) {
      this.dragManager.unregisterDraggable(gameObject);
    }    this.registeredDraggables = [];
  }

  /** Re-apply the current hand selection (the renderer rebuild cleared it). */
  private reapplySelection(): void {
    if (this.selectedHandIndex === null) return;
    if (this.selectedHandIndex >= this.getState().hand.length) {
      this.selectedHandIndex = null;
      this.uiPhase = 'idle';
      return;
    }
    this.renderer.handView.setSelected(this.selectedHandIndex);
  }

  /** Play container-safe illegal-move feedback on a spirit card. */
  private rejectSpirit(spiritId: string): void {
    const sprite =
      this.renderer.findSpiritSprite('hand', spiritId) ??
      this.renderer.findSpiritSprite('market', spiritId) ??
      this.renderer.findSpiritSprite('timeline', spiritId);
    this.animator.rejectPlacement(sprite as unknown as Phaser.GameObjects.Container);
  }
}
