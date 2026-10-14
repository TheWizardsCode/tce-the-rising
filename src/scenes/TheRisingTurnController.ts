/**
 * TheRisingTurnController -- the interactive layer for 1916: The Rising.
 *
 * This module wires the player's pointer interactions to the pure game logic
 * from the draw-or-play redesign (RISE-0MV75X0CS0059QL1) and paints the result
 * through the renderer/animator:
 *
 *   - **Draw** — the draw deck is a pile; clicking it spends Memory, opens the
 *     conversation with the front card and awards Insight when a question is
 *     chosen, after which the card lands in hand.
 *   - **Hand → play** — clicking a hand card selects it, and clicking (or
 *     dragging onto) any free canonical timeline slot plays it there, earning
 *     the placement bonus and resolving any face-off.
 *   - **Face-offs** — when a played card meets an adversary card at the same
 *     position, the two battle by strength; the loser is removed, the winner's
 *     side scores the loser's strength in VP, and the outcome is animated.
 *   - **Adversary turn** — once the player's turn settles, the adversary plays
 *     its next card to its deterministic canonical slot (resolving any
 *     face-off), the round closes and the Rising clock advances.
 *   - **Undo/redo** — every committed play is a {@link PlaceSpiritCommand} on an
 *     {@link UndoRedoManager}, so undo returns the card to hand (and rewinds
 *     the placement Insight, face-off VP and loser removal) and redo
 *     reinstates it (re-entering the round loop).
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
  applyPlay,
  evaluateVpOutcome,
  type PlacementScore,
} from '../TheRisingRules';
import { canonicalSlotCount, ROSTER, type Spirit, type Testimony } from '../TheRisingContent';
import {
  transition,
  type RisingState,
} from '../TheRisingState';
import {
  playAdversaryRound,
  type AdversaryRoundResult,
} from '../TheRisingAdversary';
import {
  chooseTestimony,
  conversationOptions,
  drawCard,
} from '../TheRisingEconomy';
import { ADVERSARIES, type Adversary } from '../TheRisingContent';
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

/** Data attached to a draggable hand card. */
export interface HandDragData {
  readonly kind: 'hand';
  readonly handIndex: number;
  readonly spiritId: string;
}

/** Any draggable card in the scene. */
export type RisingDragData = HandDragData;

/** Drop-zone data attached to any registered drop target (a canonical slot). */
export type RisingDropZoneData = number;

/** The live conversation overlay session. */
export interface ConversationSession {
  /** The spirit being conversed with. */
  readonly spirit: Spirit;
  /** The state before the draw (used by Cancel to abort and refund Memory). */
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
  /** The board renderer (draw deck/hand/timeline views). */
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
   * Called after a player turn settles (a draw or play is complete and the
   * phase returns to `idle`). The scene's round loop uses this to start the
   * adversary turn.
   */
  readonly onSpiritTurnSettled?: (state: RisingState) => void;
  /**
   * Called once a full round has completed — the adversary has played and the
   * clock has advanced. The scene uses this to autosave the end-of-round
   * checkpoint.
   */
  readonly onRoundCompleted?: (state: RisingState) => void;
  /**
   * Called once the victory-point race ends (the clock reaches 1916 and
   * {@link evaluateVpOutcome} resolves a `won`/`lost` outcome). The scene uses
   * this to clear the finished session's checkpoint (AC4).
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
  /** The shared undo/redo history for plays. */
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
  private drawZone: Phaser.GameObjects.Zone | null = null;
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
   * pointer handlers, the draw-deck hit zone and the timeline drop/click
   * slots.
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
      },
      onDragEnd: () => {
        this.renderer.clearTimelineSlotHighlights();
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
    this.clearDrawZone();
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
    this.rebuildDrawZone();
    this.rebuildTimelineSlots();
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
   * Apply a state that only affects the HUD (e.g. the end-of-round clock
   * advance) without rebuilding the card rows, so an in-flight placement
   * animation is not destroyed.
   */
  applyStateHudOnly(state: RisingState): void {
    this.setState(state);
    this.renderer.setState(state);
    this.renderer.refreshHud();
    this.onStateSettled?.(state.turn, state.phase);
  }

  /** Animate a just-played spirit from `source` to its timeline resting spot. */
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

  /** Animate a drawn card being dealt from the draw deck into the hand. */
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

  // ── Draw interaction ────────────────────────────────────

  /**
   * Handle a click on the draw deck: spend Memory, draw the front card, open
   * the conversation.
   *
   * An unaffordable draw (wrong phase, empty deck, insufficient Memory) is
   * rejected with container-safe illegal-move feedback and no state change.
   */
  handleDrawClick(): LegalityResult {
    const state = this.getState();
    if (this.uiPhase !== 'idle' || state.phase !== 'idle') {
      return illegalAction('A turn is already in progress.');
    }
    const drawn = drawCard(state);
    if (!drawn.result.legal) {
      this.animator.rejectPlacement(null);
      return drawn.result;
    }
    if (drawn.spirit === null) {
      return illegalAction('The draw deck is empty.');
    }
    const talking = transition(drawn.state, { type: 'begin-conversation' });
    if (!talking.result.legal) {
      return talking.result;
    }

    const layout = this.renderer.getLayout();
    const source = { x: layout.spiritRow.center.x, y: layout.spiritRow.center.y };

    this.applyState(talking.state);
    this.transcript?.recordDraw(
      state.turn,
      drawn.spirit.id,
      drawn.spirit.name,
      drawn.cost,
      talking.state.memory,
    );
    this.openConversation(drawn.spirit, state);
    void source;
    return legalAction();
  }

  // ── Conversation bridge ─────────────────────────────────

  /**
   * Open the conversation overlay for a freshly drawn spirit.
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
   * economy module, then reveal the testimony. The drawn card lands in hand
   * and the turn settles once the player continues.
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

    // The draw completes: the card is in hand and the turn has settled (the
    // state machine's choose-testimony resets to `idle` and increments turn).
    this.applyState(choice.state);
    session.overlay.reveal(
      choice.testimony,
      choice.insightAwarded,
      () => {
        this.closeConversation(false);
        this.onSpiritTurnSettled?.(this.getState());
      },
    );
    return legalAction();
  }

  /**
   * Close the open conversation.
   *
   * @param toPlacing When true the UI moves into placing mode; when false the
   *                  board simply returns to idle.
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
   * Abort the conversation entirely: refund the draw's Memory and restore the
   * deck, leaving the board as it was before the draw click.
   */
  cancelConversation(): void {
    const session = this.conversation;
    if (!session) return;
    session.overlay.dismiss();
    this.conversation = null;
    this.uiPhase = 'idle';
    this.applyState(session.beforeState);
  }

  // ── Hand interaction ────────────────────────────────────

  /**
   * Select a hand card for play and switch the UI into placing mode.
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

  // ── Timeline play (free placement) ───────────────────────

  /**
   * Play the selected hand card at a timeline slot.
   *
   * Free placement: any canonical slot is legal unless a player card already
   * occupies it. A legal play animates the card, awards Insight, resolves any
   * face-off and settles the player turn (the clock holds until the adversary
   * round closes); an illegal one shakes the card and leaves the timeline
   * untouched.
   */
  handleTimelineSlotClick(slotIndex: number): LegalityResult {
    const state = this.getState();
    if (this.selectedHandIndex === null) {
      return illegalAction('Select a card in hand before playing.');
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
    return this.commitPlay(spirit, slotIndex, source);
  }

  /**
   * Place a dragged hand card at a timeline slot.
   *
   * The dragged card is a hand card, so only the play applies — the drag is
   * the same play the click flow performs, and the same pricing (no extra
   * Memory). The clock holds until the adversary round closes.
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
    return this.commitPlay(spirit, slotIndex, source);
  }

  /**
   * Validate and commit a play, then end the player turn.
   *
   * The play is wrapped in a {@link PlaceSpiritCommand} so it participates in
   * the undo/redo history (the clock and the adversary round are not part of
   * the command).
   */
  private commitPlay(
    spirit: Spirit,
    slotIndex: number,
    source: { x: number; y: number } | undefined,
  ): LegalityResult {
    const state = this.getState();
    const played = applyPlay(state, spirit, slotIndex);
    if (!played.result.legal) {
      this.transcript?.recordPlacementAttempted(
        state.turn, spirit.id, slotIndex, false, played.result.reason,
      );
      this.rejectSpirit(spirit.id);
      return played.result;
    }
    if (!played.score) {
      this.rejectSpirit(spirit.id);
      return played.result;
    }
    const ended = transition(played.state, { type: 'end-turn' });
    const after = ended.result.legal ? ended.state : played.state;

    this.commitTurn(state, played.state, after, spirit.id, played.score, source, played.state.lastFaceOff);
    return legalAction();
  }

  /**
   * Commit a player turn: the play is the single undo step (a
   * {@link PlaceSpiritCommand}). Records the transcript events (including any
   * face-off), plays the Insight/VP feedback, then notifies the scene's round
   * loop so the adversary turn can start. The clock does **not** move here —
   * the adversary round advance happens once when the round closes.
   */
  private commitTurn(
    before: RisingState,
    played: RisingState,
    after: RisingState,
    spiritId: string,
    score: PlacementScore,
    source: { x: number; y: number } | undefined,
    faceOff: RisingState['lastFaceOff'],
  ): void {
    const turn = before.turn;
    const placement = played.timeline.find((entry) => entry.spiritId === spiritId);
    const slotIndex = placement?.slotIndex ?? -1;

    // Clear the hand selection before the command repaints the board.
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
      played.insight,
      score.completedEraId,
    );
    if (faceOff) {
      this.transcript?.recordFaceOff(turn, faceOff);
      if (faceOff.playerVp > 0) {
        this.transcript?.recordVpAwarded(
          turn, 'player', faceOff.playerVp, played.playerVp, played.adversaryVp,
          'face-off', this.getState().clock,
        );
      } else if (faceOff.adversaryVp > 0) {
        this.transcript?.recordVpAwarded(
          turn, 'adversary', faceOff.adversaryVp, played.playerVp, played.adversaryVp,
          'face-off', this.getState().clock,
        );
      }
    }

    const sprite = this.renderer.findSpiritSprite('timeline', spiritId);
    if (sprite) {
      this.animator.popInsight(score.total, {
        x: sprite.x,
        y: sprite.y - RISING_CARD_H / 2 - 12,
      });
    }
    this.popFaceOffFeedback(played.lastFaceOff ?? null);

    this.onSpiritTurnSettled?.(after);
  }

  /**
   * Pop the victory-point feedback for a resolved face-off (player win or
   * adversary win), using the most recent face-off record from the state.
   */
  private popFaceOffFeedback(
    faceOff: RisingState['lastFaceOff'],
  ): void {
    if (!faceOff) return;
    if (faceOff.playerVp > 0) {
      this.animator.popVp(faceOff.playerVp, 'player', {
        x: this.renderer.playerVpText.x,
        y: this.renderer.playerVpText.y + 18,
      });
    }
    if (faceOff.adversaryVp > 0) {
      this.animator.popVp(faceOff.adversaryVp, 'adversary', {
        x: this.renderer.adversaryVpText.x,
        y: this.renderer.adversaryVpText.y + 18,
      });
    }
  }

  // ── Adversary turn (one round) ───────────────────────────

  /**
   * Run the adversary's turn of the round.
   *
   * The adversary plays its next card to its deterministic canonical slot
   * (accruing `strength` victory points and resolving any face-off), the round
   * closes and the Rising clock advances one decade-band. There is no
   * player counter/decline response anymore — conflict happens only via
   * face-offs.
   *
   * Reuses the pure {@link playAdversaryRound}; an illegal play (wrong phase,
   * empty deck) leaves the state untouched and returns its structured result.
   */
  startAdversaryTurn(): AdversaryRoundResult {
    const result = playAdversaryRound(this.getState());
    if (!result.result.legal) {
      return result;
    }
    this.applyState(result.state);
    this.popAdversaryRoundFeedback(result);
    this.recordAdversaryRound(result);
    // The round is complete: autosave the checkpoint and finalize the session
    // when the clock has reached its final year.
    this.onRoundCompleted?.(result.state);
    this.maybeRecordGameEnd(result.state);
    return result;
  }

  /** Record the adversary's play, any face-off and the clock advance. */
  private recordAdversaryRound(result: AdversaryRoundResult): void {
    if (!this.transcript) return;
    const state = this.getState();
    const play = result.play;
    if (play.adversaryId !== null) {
      const adversary = this.adversaryById.get(play.adversaryId);
      this.transcript.recordAdversaryPlayed(
        state.turn,
        play.adversaryId,
        adversary?.name ?? play.adversaryId,
        adversary?.strength ?? 0,
        play.adversaryVpGained,
        state.adversaryVp,
        state.adversaryTimeline.length,
        state.clock,
      );
      if (play.adversaryVpGained > 0) {
        this.transcript.recordVpAwarded(
          state.turn,
          'adversary',
          play.adversaryVpGained,
          state.playerVp,
          state.adversaryVp,
          'adversary-play',
          state.clock,
        );
      }
    }
    const faceOff = state.lastFaceOff;
    if (faceOff && play.faceOff && faceOff.direction === 'adversary-play') {
      this.transcript.recordFaceOff(state.turn, faceOff);
      if (faceOff.adversaryVp > 0) {
        this.transcript.recordVpAwarded(
          state.turn,
          'adversary',
          faceOff.adversaryVp,
          state.playerVp,
          state.adversaryVp,
          'face-off',
          state.clock,
        );
      }
    }
    if (result.close?.clock) {
      this.transcript.recordClockAdvanced(
        state.turn,
        result.close.clock.previousYear,
        result.close.clock.newYear,
        result.close.clock.step,
      );
    }
  }

  /** Pop the adversary round's victory-point and clock feedback. */
  private popAdversaryRoundFeedback(result: AdversaryRoundResult): void {
    const state = this.getState();
    const play = result.play;
    if (play.adversaryVpGained > 0) {
      const sprite = play.adversaryId ? this.renderer.findAdversarySprite(play.adversaryId) : undefined;
      const at = sprite
        ? { x: sprite.x, y: sprite.y - RISING_CARD_H / 2 - 12 }
        : { x: this.renderer.adversaryVpText.x, y: this.renderer.adversaryVpText.y + 18 };
      this.animator.popVp(play.adversaryVpGained, 'adversary', at);
    }
    this.popFaceOffFeedback(state.lastFaceOff ?? null);
    if (result.close?.clock) {
      this.animator.popClockAdvance(result.close.clock.newYear, {
        x: this.renderer.clockText.x,
        y: this.renderer.clockText.y + 18,
      });
    }
  }

  /**
   * Record and finalize the transcript when the victory-point race ends.
   *
   * The session ends only when the Rising clock reaches 1916: the race outcome
   * is resolved through {@link evaluateVpOutcome}. A tie is a player win, so
   * only an outright loss plays the loss sting.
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
    // game is never re-saved after being cleared.
    this.onGameEnd?.(state);
  }

  // ── Undo / redo ──────────────────────────────────────────

  /** Undo the most recent play. Returns false when nothing to undo. */
  undo(): boolean {
    if (!this.undoRedo.canUndo()) return false;
    this.undoRedo.undo();
    this.selectedHandIndex = null;
    this.uiPhase = 'idle';
    return true;
  }

  /** Redo the most recently undone play. Returns false when empty. */
  redo(): boolean {
    if (!this.undoRedo.canRedo()) return false;
    this.undoRedo.redo();
    // A redone play ends the player turn, so re-enter the round loop.
    if (this.getState().phase === 'idle') {
      this.onSpiritTurnSettled?.(this.getState());
    }
    return true;
  }

  // ── Internals ───────────────────────────────────────────

  /** Wire per-sprite pointer handlers for the hand. */
  private wireCardInteractivity(): void {
    const state = this.getState();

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
            if (typeof zone === 'number') {
              this.handleHandDrop(dragged.handIndex, zone);
            }
          },
        });
        this.registeredDraggables.push(gameObject);
      }
    });
  }

  /** Rebuild the draw-deck hit zone (a click draws the front card). */
  private rebuildDrawZone(): void {
    this.clearDrawZone();
    const layout = this.renderer.getLayout();
    const zone = this.scene.add.zone(layout.spiritRow.center.x, layout.spiritRow.center.y, RISING_CARD_W, RISING_CARD_H);
    zone.setInteractive({ useHandCursor: true });
    zone.setName('draw-deck-zone');
    zone.on('pointerup', () => {
      this.handleDrawClick();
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
   * Rebuild the interactive canonical-slot zones.
   *
   * Free placement targets every canonical slot in the layout; each slot gets
   * a card-sized zone whose name is `` `timeline-slot-${slot}` ``.
   */
  private rebuildTimelineSlots(): void {
    this.clearTimelineSlots();
    const count = canonicalSlotCount(ROSTER);
    for (let slot = 0; slot < count; slot += 1) {
      const rects = this.renderer.getTimelineSlots();
      const rect = rects[slot] ?? null;
      const position = rect
        ? { x: rect.x, y: rect.y }
        : { x: this.renderer.getLayout().timeline.center.x, y: this.renderer.getLayout().timeline.center.y };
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
          return this.canAcceptHandDrop(dragged.spiritId, slot);
        },
      });
      this.timelineSlots.push(zone);
    }
  }

  /** Whether a dragged hand card may be dropped at a timeline slot. */
  private canAcceptHandDrop(spiritId: string, slotIndex: number): boolean {
    const state = this.getState();
    return state.hand.includes(spiritId) && canPlaceFree(state, spiritId, slotIndex).legal;
  }

  /**
   * The timeline slots that would legally accept the dragged card.
   *
   * Shared by the drag-start highlight and by tests: it reuses the exact
   * `canAccept` validations the drop zones use, so the highlighted set is
   * always the set a release would accept.
   */
  getValidDropSlots(data: RisingDragData): number[] {
    const count = canonicalSlotCount(ROSTER);
    const slots: number[] = [];
    for (let slot = 0; slot < count; slot += 1) {
      if (this.canAcceptHandDrop(data.spiritId, slot)) slots.push(slot);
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

  /** Unregister every draggable hand card (call before a renderer rebuild). */
  private unregisterDraggables(): void {
    if (!this.dragManager) return;
    for (const gameObject of this.registeredDraggables) {
      this.dragManager.unregisterDraggable(gameObject);
    }
    this.registeredDraggables = [];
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
      this.renderer.findSpiritSprite('timeline', spiritId);
    this.animator.rejectPlacement(sprite as unknown as Phaser.GameObjects.Container);
  }
}

/** Local free-placement guard mirroring the rules layer (avoids a cyclic import). */
function canPlaceFree(
  state: RisingState,
  spiritId: string,
  slotIndex: number,
): { readonly legal: boolean } {
  // A hand card may be played from `idle`/`placing` at any free slot.
  const inHand = state.hand.includes(spiritId);
  const occupied = state.timeline.some((entry) => entry.slotIndex === slotIndex);
  const inRange = Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < canonicalSlotCount(ROSTER);
  return { legal: inHand && !occupied && inRange };
}
