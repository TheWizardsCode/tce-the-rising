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
 *   - **Discard** — clicking a selected hand card onto the player's discard
 *     zone (or dragging a hand card onto it) moves that card to the face-up
 *     discard pile (RISE-0MVLJDY46000S9I7 AC3): the escape hatch when ordered
 *     placement leaves no legal slot. The discard is one reversible undo step
 *     and is recorded in the transcript; an illegal discard (wrong phase) is
 *     rejected with the rules reason and no state change.
 *   - **End-of-board resolution** — once both sides have filled every slot,
 *     all five face-offs resolve (strength + chronological bonus; a tie is a
 *     player win), the winner's side scores the loser's strength in VP, losing
 *     cards are removed, the clock advances to the latest winning card's death
 *     date, cards dead before the clock are swept, and the match ends when the
 *     clock reaches 1916 or a draw deck runs out (AC3). The resolution is
 *     exposed on {@link lastResolution}.
 *   - **Grace turn (side-full trigger)** — when one side fills all five slots
 *     first, the round enters a placement-only `grace` turn for the opponent:
 *     drawing is rejected with clear feedback, only a placement is accepted,
 *     and the board resolves through the **fill-triggered** pipeline, which
 *     auto-wins every unopposed slot (RISE-0MVCG55LR0095AJJ). Auto-win slots
 *     are exposed on {@link lastFillResolution} and painted with an `AUTO WIN`
 *     badge.
 *   - **Adversary round** — once the player's action settles, the adversary
 *     draws or places under the same cap (deterministic policy), and the round
 *     continues until a board resolves. During its own grace turn the
 *     adversary is forced to place, mirroring the player's placement-only
 *     rule.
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
import { CompoundCommand, UndoRedoManager } from '@core-engine/UndoRedoManager';
import { illegalAction, legalAction, type LegalityResult } from '@rule-engine';
import { createDragDropManager, type DragDropManager } from '@ui';
import {
  applyPlay,
  boardFillStatus,
  evaluateProgressiveEndCondition,
  loopBoardToStateBoard,
  resolveBoardFaceOffs,
  resolveFillTriggeredBoard,
  resolveImmediateFaceOffs,
  stateBoardToLoopBoard,
  type BoardFaceOffResolution,
  type BoardSide,
  type FillTriggeredResolution,
  type ImmediateFaceOffResolution,
  type ImmediateFaceOffStep,
  type ImmediatePlacement,
  type LoopBoard,
  type ProgressiveEndConditionEvaluation,
  type SlotFaceOff,
  type SupportBonus,
} from '../TheRisingRules';
import { getProgressionMechanic, type ProgressionMechanic } from '../TheRisingProgression';
import {
  advanceClockToLatestWinning,
  isConfirmedGameOver,
  sweepBoardByClock,
} from '../TheRisingClock';
import { ROSTER, ADVERSARIES, type Spirit, type Adversary } from '../TheRisingContent';
import {
  BOARD_SLOT_COUNT,
  stackDepth,
  stackMembers,
  topOfStack,
  transition,
  type BoardSlot,
  type RisingState,
} from '../TheRisingState';
import { drawCard } from '../TheRisingEconomy';
import { beginAdversaryTurn, playAdversaryRound, type AdversaryRoundResult } from '../TheRisingAdversary';
import {
  RISING_BOARD_CARD_OFFSET, RISING_CARD_H, RISING_CARD_W, RISING_SPIRIT_BG, RISING_ADVERSARY_BG,
  TheRisingRenderer, type AutoWinIndicationView, type BothCardVpIndicationView, type FaceOffIndicationView
} from './TheRisingRenderer';
import { RISING_HELPER_TUCK_INSET_FRACTION } from './TheRisingConstants';
import {
  attackBeatOffset,
  cascadeReleaseOffset,
  cascadeStepOffset,
  splitBeatOffset,
  RISING_END_ROUND_FLY_IN_OFFSET,
  RISING_END_ROUND_RELEASE_OFFSET,
  RISING_END_ROUND_REVEAL_OFFSET,
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
  RISING_END_ROUND_TOTALS_OFFSET,
  RISING_REVEAL_LANDING_GAP,
  type HelperTuckMove,
  type RisingCardTarget,
  type TimelineShiftCardMove,
  type TheRisingAnimator,
} from './TheRisingAnimator';
import type { TheRisingTranscriptRecorder } from '../TheRisingTranscript';
import { TheRisingEventLog } from '../TheRisingEvents';
import type { GameEventEmitter } from '@core-engine/GameEventEmitter';
import { DiscardSpiritCommand, PlaceSpiritCommand, ResolveBoardCommand } from './TheRisingCommands';

// The turn's undo/redo commands live in a Phaser-free module
// (`TheRisingCommands.ts`) so they can be unit-tested in Node; they are
// re-exported here for callers that referenced them on the controller.
export {
  AdvanceClockCommand,
  DiscardSpiritCommand,
  PlaceSpiritCommand,
  ResolveBoardCommand,
} from './TheRisingCommands';

/** The UI interaction mode (separate from the pure state-machine phase). */
export type RisingUiPhase = 'idle' | 'placing';

/** Distance (px) a selected hand card is raised out of the hand row. */
export const HAND_SELECTION_LIFT = 20;

/**
 * The progression mechanics driven by the immediate face-off cascade
 * (RISE-0MVPXOD4E009V20N).
 *
 * Both flag mechanics resolve a contested slot the moment it forms, bypass the
 * legacy grace/board-resolution phases and reuse the same end condition. They
 * differ only in the pure rules disposal policy: `progressiveFaceOff` keeps the
 * winner on the board, `instantFaceOff` sends every resolved card to its
 * owner's deck bottom / discard pile. A mechanic outside this set never enters
 * the cascade — `latestDeath` keeps its legacy fill/grace/resolve/clock/sweep
 * flow (RISE-0MVM8CS9S004ADDS).
 */
const IMMEDIATE_FACE_OFF_MECHANICS: ReadonlySet<ProgressionMechanic> = new Set([
  'progressiveFaceOff',
  'instantFaceOff',
]);

// ── Gated end-of-round timeline beats (F1, RISE-0MVCRFJ34004EHKC) ──────────
//
// The gated end-of-round presentation (RISE-0MVCRIASQ000KZ3Y, re-paced by
// RISE-0MVCFXSLO003GV6K; per-pair attack + split/dissolve added by
// RISE-0MVFSARH7009U5P9 / RISE-0MVFSAUCT004YMMO) plays beat-by-beat from the
// resolution trigger: death sweep → per contested pair, slash then
// split/dissolve before its slot's face-off indication reveals → winning-card
// VP fly-in → clock/VP pops, then the queued continuation callbacks release
// (AC1/AC2). The beat offsets are composed from the F1 pacing constants in
// TheRisingAnimator; the last reveal, the flight and the totals each get a
// readable pause, and the continuation release still lands at
// RISING_END_ROUND_RELEASE_OFFSET (the full-motion total minus the placement
// lead-in that triggers the resolution).

/**
 * Offset (ms) between successive per-slot face-off reveals.
 *
 * The first reveal lands at {@link RISING_END_ROUND_REVEAL_OFFSET}; slot `i`
 * follows at `REVEAL_OFFSET + i * SLOT_REVEAL_INTERVAL`, so the resolved
 * battles play out one at a time instead of flashing up together.
 */
const RESOLUTION_SLOT_REVEAL_INTERVAL = RISING_END_ROUND_SLOT_REVEAL_INTERVAL;

/** Data attached to a draggable hand card. */
export interface HandDragData {
  readonly kind: 'hand';
  readonly handIndex: number;
  readonly spiritId: string;
}

/** Any draggable card in the scene. */
export type RisingDragData = HandDragData;

/** Drop-zone data attached to a registered drop target: a board slot index, or the discard zone. */
export type RisingDropZoneData = number | 'discard';

/**
 * A contested losing card held alive across a resolution repaint
 * (RISE-0MVFSAUCT004YMMO AC4).
 *
 * The card's container is detached from the renderer's tracked board sprite
 * set before the repaint so `clearBoard()` does not destroy it; it stays on
 * screen until its own pair's split/dissolve beat, which destroys it.
 */
export interface DeferredLoser {
  /** The board slot the losing card occupied. */
  readonly slotIndex: number;
  /** The losing side. */
  readonly side: BoardSide;
  /** The detached card container (still a live display object). */
  readonly sprite: Phaser.GameObjects.Container;
  /** The card's display label, painted onto the two split halves. */
  readonly label: string;
  /** The half-card fill colour (the loser's own palette). */
  readonly halfColour: number;
}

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
   * resolve the board). Held back for the board-resolution path: the scene's
   * round loop uses this release callback to start the adversary turn only
   * after the gated end-of-round presentation completes (AC1).
   */
  readonly onSpiritTurnSettled?: (state: RisingState) => void;
  /**
   * Called once a full round has completed — the adversary has drawn or played
   * and the turn has settled. For a board resolution this fires at the delayed
   * release beat (after the gated presentation); the scene never autosaves
   * here — it autosaves on settle (`onStateSettled`), so a quit during the
   * ~3-4s window keeps the resolved state (AC3).
   */
  readonly onRoundCompleted?: (state: RisingState) => void;
  /**
   * Called once the gated end-of-round presentation releases its gate — the
   * final beat landed and player input, the auto adversary turn and undo/redo
   * re-enable (AC4/Q1A). Unlike {@link onRoundCompleted}, this fires on every
   * gate release, **including a `ResolveBoardCommand` redo** that replays the
   * sequence without a queued continuation, so the scene can always re-enable
   * its undo/redo buttons at release.
   */
  readonly onResolutionSequenceReleased?: () => void;
  /**
   * Called once the match ends — the clock reaches 1916 or a draw deck runs out
   * after a board resolves. The scene uses this to show the game-over modal and
   * clear the finished session's checkpoint (AC3).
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

  /**
   * The retired conversation overlay handle. Always `null` — the confirmed
   * loop has no conversation UI (AC4); kept so callers probe fail closed.
   */
  public conversation: null = null;

  /**
   * The most recent end-of-board resolution, or `null` before the first
   * (AC3). Written whenever the shared board resolves through the standard
   * fully-full pipeline (a **side-full** grace resolution is exposed on
   * {@link lastFillResolution} instead).
   */
  public lastResolution: BoardFaceOffResolution | null = null;

  /**
   * The most recent **fill-triggered** (side-full grace) resolution, or `null`
   * before the first (RISE-0MVCG55LR0095AJJ AC3/AC4). Written when a side-full
   * board resolves with unopposed auto-wins.
   */
  public lastFillResolution: FillTriggeredResolution | null = null;

  /**
   * The most recent **immediate** (`progressiveFaceOff` / `instantFaceOff`)
   * resolution, or `null` before the first and under `latestDeath`.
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
  private boardSlots: Phaser.GameObjects.Zone[] = [];
  private drawZone: Phaser.GameObjects.Zone | null = null;
  /** The player's discard-zone hit zone (RISE-0MVLJDY46000S9I7 AC2/AC3). */
  private discardZone: Phaser.GameObjects.Zone | null = null;
  private gestureDragged = false;
  private attached = false;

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
   * Install the input wiring: selection lift, drag-and-drop manager, hand card
   * pointer handlers, the draw-deck hit zone and the board drop/click slots.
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
        this.renderer.setBoardSlotHighlights(
          data ? this.getValidDropSlots(data) : [],
        );
      },
      onDragEnd: () => {
        this.renderer.clearBoardSlotHighlights();
      },
      onIllegal: (payload) => {
        const data = payload.data as RisingDragData | undefined;
        if (data?.spiritId) {
          // The reason comes from the drop zone's `illegalReason` resolver (or
          // the draggable's) via the core drag-drop payload; without one the
          // rejection falls back to the historical shake-only feedback.
          this.rejectSpirit(data.spiritId, payload.reason);
        }
      },
    });

    this.refresh();
  }

  /** Remove all input wiring and overlay objects. Never throws. */
  destroy(): void {
    this.clearDrawZone();
    this.clearDiscardZone();
    this.unregisterDraggables();
    this.clearBoardSlotZones();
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
    this.wireCardInteractivity();
    this.reapplySelection();
  }

  /**
   * Apply a new state to the board.
   *
   * The renderer rebuilds its sprites, so the drag/drop registrations and the
   * board slot zones are re-installed around the repaint.
   */
  applyState(state: RisingState): void {
    const previous = this.getState();
    this.setState(state);
    this.refresh();
    this.emitRoundBoundary(previous, state);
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

  /** Animate a just-played spirit from `source` to its board resting spot. */
  animatePlacement(spiritId: string, source: { x: number; y: number } | undefined): void {
    const sprite = this.renderer.findSpiritSprite('board', spiritId);
    if (!sprite) return;
    const destination = { x: sprite.x, y: sprite.y };
    if (source) {
      sprite.x = source.x;
      sprite.y = source.y;
    }
    this.animator.placeOnBoard({
      target: sprite as unknown as Phaser.GameObjects.Container,
      destination,
    });
  }

  /**
   * Animate a drawn card being dealt from the draw deck into the hand.
   *
   * The drawn spirit is presented face-down for the flight (a shared card-back
   * overlay) and flips face-up in place once it lands, with the reveal beat
   * playing at the flip's start (RISE-0MVCFRD8I007Z1W3 AC1). Under reduced
   * motion the card snaps — no flight and no flip — and the animator plays the
   * deal + reveal beats itself. `onComplete` fires once the whole draw
   * presentation (deal + flip, or the reduced snap) settles.
   */
  animateDeal(
    spiritId: string,
    source: { x: number; y: number } | undefined,
    onComplete?: () => void,
  ): void {
    const sprite = this.renderer.findSpiritSprite('hand', spiritId);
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
      this.renderer.showSpiritCardBack(card, spiritId);
    }
    this.animator.dealFromMarket({
      target: card,
      source: source ?? destination,
      destination,
      reveal: true,
      onReveal: () => this.renderer.showSpiritFace(card, spiritId),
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

  // ── Draw interaction (free draw, AC2) ────────────────────

  /**
   * Handle a click on the draw deck: move the front card into the hand for
   * free (no Memory, no conversation). An illegal draw (wrong phase, empty
   * deck, hand at the cap) is rejected with container-safe feedback.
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
    // AC6 (RISE-0MVCUDRE005G9B6): the player's grace turn is placement-only —
    // drawing is rejected with clear feedback (the state machine's grace rule
    // surfaced through the interactive layer).
    if (state.phase === 'grace') {
      const message =
        'The grace turn is placement-only: drawing is not allowed during it.';
      this.animator.rejectPlacement(null, message);
      return illegalAction(message);
    }
    const drawn = drawCard(state);
    if (!drawn.result.legal) {
      // A refused draw is explained too: the shared routine renders the toast
      // even with no card to shake (RISE-0MVPXGMQD0001DUI).
      this.animator.rejectPlacement(null, drawn.result.reason);
      return drawn.result;
    }
    if (drawn.spirit === null) {
      return illegalAction('The draw deck is empty.');
    }

    const layout = this.renderer.getLayout();
    const source = { x: layout.drawDeck.center.x, y: layout.drawDeck.center.y };

    this.applyState(drawn.state);
    // The drawn card's position in the pre-draw deck, when it can be resolved
    // (always the front card, index 0, for the free draw).
    const deckIndex = state.drawDeck.indexOf(drawn.spirit.id);
    this.eventLog.draw(
      state.turn,
      drawn.spirit.id,
      drawn.spirit.name,
      drawn.cost,
      drawn.state.hand.length,
      deckIndex >= 0 ? deckIndex : undefined,
    );
    // Present the drawn card (face-down flight + in-place reveal), then hand
    // the turn to the adversary round. Deferring the settle until the whole
    // draw presentation completes keeps the round from repainting over the
    // in-flight card (RISE-0MVCFRD8I007Z1W3 AC1/AC3).
    this.drawPresentationActive = true;
    this.animateDeal(drawn.spirit.id, source, () => {
      this.drawPresentationActive = false;
      // The immediate face-off mechanics (`progressiveFaceOff` /
      // `instantFaceOff`, RISE-0MVM8CS9S004ADDS): a draw can push the
      // drawing side's hand to the cap while the opponent holds the last slot,
      // so the end condition is re-evaluated after the draw settles.
      if (this.isProgressiveMechanic()) {
        const checked = this.applyProgressiveEndCheck(drawn.state);
        this.applyState(checked.state);
        if (checked.over) {
          this.finishProgressiveGame(checked.state);
          return;
        }
        this.notifyTurnSettled(checked.state, checked.state.phase);
        return;
      }
      this.notifyTurnSettled(drawn.state, drawn.state.phase);
    });
    return legalAction();
  }

  // ── Hand interaction ────────────────────────────────────

  /**
   * Select a hand card for play and switch the UI into placing mode, or
   * deselect it when the already-selected card is clicked again.
   *
   * The deselect gesture (RISE-0MVE8EHGP008T1YS) is a toggle: clicking the
   * currently selected card again cancels the pending play — `selectedHandIndex`
   * returns to `null`, `uiPhase` returns to `'idle'` and the renderer clears the
   * visual selection (`handView.setSelected(null)` drops the card back to its
   * resting row position), so the free-draw action is available again. A
   * deselect is a legal no-op over the pure rules state: no hand/clock/VP/board
   * mutation happens on select/deselect cycles.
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
    // Deselect gesture: clicking the already-selected card again cancels the
    // pending play and returns to the idle draw-or-play state (legal no-op).
    if (handIndex === this.selectedHandIndex) {
      this.selectedHandIndex = null;
      this.uiPhase = 'idle';
      this.renderer.handView.setSelected(null);
      return legalAction();
    }
    this.selectedHandIndex = handIndex;
    this.uiPhase = 'placing';
    this.renderer.handView.setSelectionLift(HAND_SELECTION_LIFT);
    this.renderer.handView.setSelected(handIndex);
    return legalAction();
  }

  // ── Shared-board play (ordered placement) ────────────────

  /**
   * Play the selected hand card at a board slot.
   *
   * Ordered placement: the slot is legal only when it is empty and the
   * card's death year keeps the player's occupied row non-decreasing left →
   * right (RISE-0MVLFNI8I004PK1B), so the highlight path and this click path
   * share one legality source. A legal play animates the card, resolves the
   * board when it becomes full, and settles the player action (the clock holds
   * until the adversary round closes or the board resolves); an illegal one
   * shakes the card and leaves the board untouched.
   */
  handleBoardSlotClick(slotIndex: number): LegalityResult {
    const state = this.getState();
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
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
   * Place a dragged hand card at a board slot.
   *
   * The drag is the same play the click flow performs.
   */
  handleHandDrop(handIndex: number, slotIndex: number): LegalityResult {
    const state = this.getState();
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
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

  // ── Discard interaction (RISE-0MVLJDY46000S9I7, AC3) ──────

  /**
   * Handle a click on the player's discard zone: discard the selected hand
   * card to the face-up discard pile (the escape hatch when ordered placement
   * leaves no legal slot). With no selection the click is rejected; an
   * illegal discard (wrong phase, card not in hand) is rejected with the
   * rules reason and leaves the state untouched.
   */
  handleDiscardZoneClick(): LegalityResult {
    const state = this.getState();
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    if (this.selectedHandIndex === null) {
      return illegalAction('Select a card in hand before discarding.');
    }
    const spiritId = state.hand[this.selectedHandIndex];
    if (!spiritId) {
      return illegalAction('The selected hand card is no longer available.');
    }
    const spirit = this.rosterById.get(spiritId);
    if (!spirit) {
      return illegalAction(`Unknown spirit "${spiritId}".`);
    }
    return this.commitDiscard(spirit);
  }

  /**
   * Discard a hand card dragged onto the discard zone.
   *
   * The drag is the same discard the click flow performs — the same legality
   * gate, so an illegal drop is rejected with the rules reason and no state
   * change.
   */
  handleDiscardDrop(handIndex: number): LegalityResult {
    const state = this.getState();
    if (this.resolutionSequenceActive) {
      return illegalAction('The end-of-round resolution is still playing.');
    }
    const spiritId = state.hand[handIndex];
    if (!spiritId) {
      return illegalAction(`No card at hand slot ${handIndex}.`);
    }
    const spirit = this.rosterById.get(spiritId);
    if (!spirit) {
      return illegalAction(`Unknown spirit "${spiritId}".`);
    }
    this.selectedHandIndex = handIndex;
    return this.commitDiscard(spirit);
  }

  /**
   * Validate and commit a discard, then settle the player action.
   *
   * A discard consumes the player's action, so the state is settled back to
   * `idle` (via the state machine's `end-turn`) once the discard commits — a
   * lingering `discard` phase would block the adversary's placement, whose
   * transition only accepts `idle`/`draw`/`place`/`grace`. The discard and
   * its settle are committed as **one undo step** ({@link DiscardSpiritCommand})
   * whose `after` state is the settled one, so redo reapplies it coherently and
   * undo restores the hand, pile and phase exactly. The discard is recorded in
   * the transcript (autosaved on the `discard` event). When the discard was
   * the single grace-turn action, the fill-triggered board resolution runs
   * immediately (one compound undo step, like a board-filling play); otherwise
   * the adversary round is offered through {@link onSpiritTurnSettled}.
   */
  private commitDiscard(spirit: Spirit): LegalityResult {
    const state = this.getState();
    const discarded = transition(state, { type: 'discard-spirit', spiritId: spirit.id });
    if (!discarded.result.legal) {
      this.rejectSpirit(spirit.id, discarded.result.reason);
      return discarded.result;
    }

    this.selectedHandIndex = null;
    this.uiPhase = 'idle';
    // One record-and-emit call: the transcript peer plus the live `discard`
    // event, at the commit point (parent AC3).
    this.eventLog.discard(
      state.turn,
      'player',
      spirit.id,
      spirit.name,
      discarded.state.hand.length,
    );

    // The immediate face-off mechanics (`progressiveFaceOff` /
    // `instantFaceOff`, RISE-0MVM8CS9S004ADDS): a discard cannot resolve a
    // contest, so the action simply settles (minus the legacy grace /
    // board-resolution phases) and the end condition is re-evaluated.
    if (this.isProgressiveMechanic()) {
      const checked = this.applyProgressiveEndCheck(discarded.state);
      this.undoRedo.execute(
        new DiscardSpiritCommand(this, state, checked.state, spirit.id),
      );
      if (checked.over) {
        this.finishProgressiveGame(checked.state);
      } else {
        this.notifyTurnSettled(checked.state, checked.state.phase);
      }
      return legalAction();
    }

    // A grace-turn discard is the no-legal-placement escape that ends the
    // round: the state machine resolves the round immediately, so the discard
    // and the fill-triggered resolution are committed as one compound undo
    // step (AC4 — one undo restores the board/VP/clock exactly).
    if (discarded.state.phase === 'board-resolution') {
      const resolved = this.computeBoardResolution(discarded.state);
      this.deferResolutionContinuation(() => {
        this.recordResolutionTranscript(state.turn, state.clock, resolved, 'player-play');
        if (resolved.gameOver) return;
        this.notifyTurnSettled(resolved.next, resolved.next.phase);
      });
      this.undoRedo.execute(new CompoundCommand([
        new DiscardSpiritCommand(this, state, discarded.state, spirit.id),
        new ResolveBoardCommand(this, discarded.state, resolved.next, resolved.resolution),
      ]));
      return legalAction();
    }

    // Settle the discard back to `idle` so the adversary round can run: the
    // `adversary-play` transition accepts only idle/draw/place/grace, so a
    // lingering `discard` phase would reject the adversary's placement.
    const settled = transition(discarded.state, { type: 'end-turn' }).state;
    this.undoRedo.execute(new DiscardSpiritCommand(this, state, settled, spirit.id));
    this.notifyTurnSettled(settled, settled.phase);
    return legalAction();
  }

  /**
   * Validate and commit a play, then settle the player action.
   *
   * When the play fills the shared board, the end-of-board resolution runs
   * immediately; otherwise the adversary round is offered through
   * {@link onSpiritTurnSettled}.
   */
  private commitPlay(
    spirit: Spirit,
    slotIndex: number,
    source: { x: number; y: number } | undefined,
  ): LegalityResult {
    const state = this.getState();
    const played = applyPlay(state, spirit, slotIndex);
    if (!played.result.legal) {
      // One record-and-emit call at the rejection commit point: the live feed
      // carries the verbatim rules `reason`, before any rejection feedback
      // plays (parent AC3).
      this.eventLog.placementAttempted(
        state.turn, 'player', spirit.id, slotIndex, false, played.result.reason,
      );
      // The explanation is shown through the single rejection-feedback choke
      // point, so the toast text is the rules-layer `reason` verbatim.
      this.rejectSpirit(spirit.id, played.result.reason);
      return played.result;
    }

    this.selectedHandIndex = null;
    this.uiPhase = 'idle';

    // The immediate face-off mechanics (`progressiveFaceOff` /
    // `instantFaceOff`, RISE-0MVM8CS9S004ADDS): the placement may contest a
    // slot immediately — resolve the cascade, fold it into one undo step and
    // present it beat by beat. The legacy fill → grace → resolve → clock →
    // sweep flow is never entered on this path.
    if (this.isProgressiveMechanic()) {
      this.eventLog.placementAttempted(
        state.turn, 'player', spirit.id, slotIndex, true, undefined, played.state.phase,
      );
      const cascade = this.resolveProgressiveCascade(
        played.state,
        { side: 'player', slotIndex },
        'player-play',
      );
      this.recordProgressiveTranscript(state.turn, played.state, cascade, 'player-play');
      // One undo step: the placement plus every cascade fold. The placement
      // flight is skipped when a step resolved, because the cascade owns the
      // motion (the placed card may itself be removed or shifted).
      this.undoRedo.execute(new PlaceSpiritCommand(
        this,
        state,
        cascade.next,
        spirit.id,
        cascade.resolution.steps.length === 0 ? source : undefined,
      ));
      this.presentProgressiveCascade(played.state, cascade, () => {
        if (cascade.over) {
          this.finishProgressiveGame(cascade.next);
          return;
        }
        this.notifyTurnSettled(cascade.next, cascade.next.phase);
      });
      return legalAction();
    }

    // A play that fills the shared board — or resolves through the grace
    // turn's fill trigger (one side full, RISE-0MVCG55LR0095AJJ) — is
    // committed as one compound undo step: the placement plus the whole board
    // resolution (face-offs/auto-wins, VP, clock and sweep), so undo restores
    // the board/VP/clock exactly (AC4).
    if (played.state.phase === 'board-resolution') {
      const resolved = this.computeBoardResolution(played.state);
      this.eventLog.placementAttempted(
        state.turn, 'player', spirit.id, slotIndex, true, undefined, played.state.phase,
      );
      // Record and emit the resolution **at the rules commit** (never from the
      // gated presentation — parent AC3); only the callbacks are queued for the
      // final beat, so the next round cannot begin — or repaint over — the
      // sequence mid-play (AC2/AC3).
      this.recordResolutionTranscript(state.turn, state.clock, resolved, 'player-play');
      this.deferResolutionContinuation(() => {
        this.completeResolutionPresentation(resolved);
        if (resolved.gameOver) return;
        this.notifyTurnSettled(resolved.next, resolved.next.phase);
      });
      this.undoRedo.execute(new CompoundCommand([
        new PlaceSpiritCommand(this, state, played.state, spirit.id, source),
        new ResolveBoardCommand(this, played.state, resolved.next, resolved.resolution),
      ]));
      return legalAction();
    }

    this.undoRedo.execute(new PlaceSpiritCommand(this, state, played.state, spirit.id, source));

    this.eventLog.placementAttempted(
      state.turn, 'player', spirit.id, slotIndex, true, undefined, played.state.phase,
    );
    this.notifyTurnSettled(played.state, played.state.phase);
    return legalAction();
  }

  // ── End-of-board resolution (AC3) ─────────────────────────

  /** Whether a resolution object carries per-slot face-off battles. */
  private static isFullResolution(
    resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ): resolution is BoardFaceOffResolution {
    return 'faceOffs' in resolution;
  }

  /**
   * Whether the board resolves through the **fill-triggered** pipeline: one
   * side filled all five slots (the grace turn; RISE-0MVCG55LR0095AJJ AC3/AC4).
   *
   * A side-full board auto-wins each unopposed slot ({@link resolveFillTriggeredBoard})
   * instead of resolving only the contested face-offs, so the controller picks
   * the fill-triggered resolution for the grace turn and the standard
   * end-of-board resolution for a fully full board.
   */
  private hasSideFilledBoard(state: RisingState): boolean {
    return boardFillStatus(this.toLoopBoard(state)) === 'side-full';
  }

  /**
   * Resolve a full shared board: per-slot face-offs, VP accrual, the death-
   * date clock advance, the death sweep and the game-over check (AC3).
   *
   * The resolution is pure-first — {@link resolveBoardFaceOffs},
   * {@link advanceClockToLatestWinning}, {@link sweepBoardByClock} and
   * {@link isConfirmedGameOver} decide the next state — and the outcome is
   * then painted: VP pops, the clock pop, per-slot face-off markers on the
   * surviving cards and the game-over modal.
   */
  private resolveEndOfBoard(
    state: RisingState,
    direction: 'player-play' | 'adversary-play',
  ): RisingState {
    const resolved = this.computeBoardResolution(state);
    // Events at the rules commit; only the presentation callbacks wait for the
    // gated sequence's final beat (AC2/AC3).
    this.recordResolutionTranscript(state.turn, state.clock, resolved, direction);
    this.deferResolutionContinuation(() => {
      this.completeResolutionPresentation(resolved);
    });
    this.applyBoardResolution(state, resolved.next, resolved.resolution);
    return resolved.next;
  }

  /**
   * The pure part of a board resolution: one state in, the resolved state
   * out, plus the inspectable per-slot resolution and the death-swept ids.
   *
   * A **side-full** board (one side filled, the grace turn) resolves through
   * {@link resolveFillTriggeredBoard}, so unopposed slots auto-win (scoring
   * the winning card's own strength and advancing the death-date clock); a
   * fully full board keeps the existing end-of-board pipeline unchanged.
   */
  private computeBoardResolution(state: RisingState): {
    readonly next: RisingState;
    readonly resolution: BoardFaceOffResolution | FillTriggeredResolution;
    /** The contested battles only (a {@link BoardFaceOffResolution} view of a
     * side-full board's face-offs, used for the transcript and presentation). */
    readonly contested: BoardFaceOffResolution | null;
    readonly deathSweptIds: readonly string[];
    readonly gameOver: boolean;
  } {
    const board = this.toLoopBoard(state);
    const resolution = this.hasSideFilledBoard(state)
      ? resolveFillTriggeredBoard(board)
      : resolveBoardFaceOffs(board);
    const clock = advanceClockToLatestWinning(state.clock, resolution.winningDeathYears);
    const swept = sweepBoardByClock(resolution.swept, clock);
    const gameOver = isConfirmedGameOver(clock, state.drawDeck.length, state.adversaryDeck.length);
    // The cards the death sweep removed beyond the face-off losers: every card
    // dead before the new clock (both sides). Kept for the transcript.
    const survivingIds = new Set(swept.cards.map((card) => card.cardId));
    const deathSweptIds = resolution.swept.cards
      .filter((card) => !survivingIds.has(card.cardId))
      .map((card) => card.cardId);

    return {
      next: {
        ...state,
        phase: gameOver ? 'game-over' : 'idle',
        board: this.fromLoopBoard(swept, state.board),
        playerVp: state.playerVp + resolution.playerVpGained,
        adversaryVp: state.adversaryVp + resolution.adversaryVpGained,
        clock,
        gameOver,
      },
      resolution,
      // The contested battles of a side-full board (the fill-triggered
      // resolution leaves unopposed slots out); on a fully full board the
      // resolution already is the battle list.
      contested: this.hasSideFilledBoard(state)
        ? resolveBoardFaceOffs(board)
        : null,
      deathSweptIds,
      gameOver,
    };
  }

  /**
   * Commit a resolved board state and play the gated end-of-round presentation.
   *
   * The rules state settles immediately (death sweep, repaint, VP/clock — AC2),
   * then the presentation plays beat-by-beat on a timeline composed from the
   * F1 step-gap constants: death sweep → per-slot face-off reveal →
   * winning-card VP fly-in → clock/VP pops (AC1). The queued continuation
   * callbacks (`onRoundCompleted` / `onSpiritTurnSettled` / `onGameEnd`) and
   * player input release only on the final beat (AC2/AC3); under reduced
   * motion every beat collapses to the same tick (AC5).
   *
   * Implemented on the controller (it plays the sweep animation through the
   * renderer/animator) and driven by the undo/redo {@link ResolveBoardCommand}
   * so a redo replays the same gated sequence deterministically (AC4). The
   * superseded fire-and-forget launch — every step scheduled back-to-back in
   * well under a second with the continuation callbacks released immediately —
   * is replaced by this gated timeline.
   */
  applyBoardResolution(
    before: RisingState,
    after: RisingState,
    resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ): void {
    if (TheRisingTurnController.isFullResolution(resolution)) {
      this.lastResolution = resolution;
    } else {
      this.lastFillResolution = resolution;
    }

    // A second resolution mid-sequence (e.g. an out-of-band redo) must not
    // start a parallel timeline: settle the visual state only — the running
    // sequence owns the gate and releases exactly once (AC4). The deferred
    // loser stays live (it was detached from the sprite set on the first
    // commit and its split beat is already scheduled), so it is neither
    // double-swept here nor leaked (RISE-0MVFSAUCT004YMMO).
    if (this.resolutionSequenceActive) {
      this.sweepAwayRemoved(before, after);
      this.applyState(after);
      return;
    }
    this.resolutionSequenceActive = true;

    // Rules state settles immediately (AC2). First, the contested losers are
    // detached from the board sprite set, so the imminent repaint (beat 1)
    // does NOT destroy them — each survives to its own pair's beat and is
    // destroyed by its split/dissolve there (RISE-0MVFSAUCT004YMMO AC4).
    // Clock-swept removals (no pair) are left tracked and keep today's
    // immediate sweep (AC10).
    const deferredLosers = this.captureContestedLosers(resolution);
    this.sweepAwayRemoved(before, after);
    this.applyState(after);

    // Gated presentation timeline (AC1): each beat is scheduled at its fixed
    // offset composed from the F1 pacing constants above; under reduced
    // motion every beat collapses to the same tick (AC5). The reveal beat
    // also launches the face-off SFX sequence (reveal → whoosh → landing-tick),
    // which stays ordered through SoundManager/safePlaySound regardless of
    // motion (AC5). The per-slot reveals themselves are scheduled by
    // {@link paintResolutionFeedback}, one per resolved slot.
    //
    // The contested pairs' attack beats are scheduled first so, under reduced
    // motion (all beats on the same tick), the slash/impact still plays before
    // the face-off reveal sequence (AC11). Each beat ends exactly when its
    // slot's panel reveals, so the slash lands first and the panel last (Q2-A).
    // Each deferred loser's split/dissolve then starts just after its pair's
    // slash (see {@link splitBeatOffset}) and completes before the panel
    // reveals — inside the same pair beat (AC3/AC5).
    this.scheduleAttackBeats(before, resolution);
    this.scheduleLoserSplits(deferredLosers);
    this.scheduleResolutionBeat(RISING_END_ROUND_REVEAL_OFFSET, () => {
      this.animator.playFaceOffSfxSequence();
    });
    this.paintResolutionFeedback(before, resolution);
    // The VP flight starts once every slot reveal has been read; the
    // indication overlay clears the moment the winning cards leave, so the
    // resolved board stays readable up to the flight (AC5).
    this.scheduleResolutionBeat(RISING_END_ROUND_FLY_IN_OFFSET, () => {
      this.renderer.clearFaceOffIndications();
      this.flyWinningCardsToVpCounters(resolution);
    });
    this.scheduleResolutionBeat(RISING_END_ROUND_TOTALS_OFFSET, () => {
      this.popResolutionTotals(after, resolution);
    });
    this.scheduleResolutionBeat(RISING_END_ROUND_RELEASE_OFFSET, () => {
      // Release on the final beat (AC2/AC3): the rules state settled long
      // ago and the clock/VP pops have landed, so this only fires the queued
      // end-of-round continuations and re-enables player input / the auto
      // adversary turn.
      this.resolutionSequenceActive = false;
      const continuation = this.pendingResolutionContinuation;
      this.pendingResolutionContinuation = null;
      continuation?.();
      // AC4/Q1A: signal the release on every gate-clear, including a redo
      // whose continuation was already consumed, so the scene can re-enable
      // its undo/redo buttons deterministically.
      this.onResolutionSequenceReleased?.();
    });
  }

  /**
   * Schedule one fight beat per contested board slot (AC1/AC2/AC9, parent
   * AC6).
   *
   * The contested pairs are read from the resolution in slot order: a full
   * board's face-offs, or a fill-triggered resolution's **contested** slots
   * only — an unopposed auto-win slot has no losing card to strike, so it gets
   * no beat and keeps its `AUTO WIN` badge and VP fly-in (AC9). Each beat is
   * scheduled once, at {@link attackBeatOffset}, which composes the pacing
   * constants so the lunge-and-slash finishes exactly as that slot's
   * indication panel reveals (no literals, no new timeline window).
   *
   * One beat carries the pair's whole fight: the winner's attack **and** each
   * side's support helpers tucking in behind their own champion (parent AC6).
   * The tuck runs inside the same beat — in parallel with the attack — and its
   * fixed total fits the attack beat's window, so the gated per-pair timeline
   * never grows (AC9). Auto-win slots have no support read-out, hence no tuck.
   *
   * The winner's board sprite is the attacker; the loser's card centre — the
   * slot centre offset toward the losing side by the shared card geometry —
   * is the aim point. A missing sprite (graceful degradation) skips the travel
   * rather than throwing, leaving the panel-only presentation. Presentation
   * only: rules state is never touched.
   */
  private scheduleAttackBeats(
    before: RisingState,
    resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ): void {
    const pairs: {
      slotIndex: number;
      winner: BoardSide;
      loser: BoardSide;
      battle?: SlotFaceOff;
    }[] = [];
    if (TheRisingTurnController.isFullResolution(resolution)) {
      for (const battle of resolution.faceOffs) {
        pairs.push({
          slotIndex: battle.slotIndex,
          winner: battle.winner,
          loser: battle.loser,
          battle,
        });
      }
    } else {
      // The fill-triggered resolution carries no support record of its own;
      // derive each contested slot's battle from the same pure end-of-board
      // pipeline the panels use, so the tuck reads the same authoritative
      // ids/strengths (parent AC5/AC6).
      const contestedBySlot = new Map(
        resolveBoardFaceOffs(this.toLoopBoard(before)).faceOffs.map(
          (battle) => [battle.slotIndex, battle] as const,
        ),
      );
      for (const outcome of resolution.slots) {
        // Unopposed auto-wins have no loser, hence no fight (AC9).
        if (!outcome.contested || !outcome.winner || !outcome.loser) continue;
        const battle = contestedBySlot.get(outcome.slotIndex);
        pairs.push({
          slotIndex: outcome.slotIndex,
          winner: outcome.winner,
          loser: outcome.loser,
          ...(battle ? { battle } : {}),
        });
      }
    }
    pairs.sort((a, b) => a.slotIndex - b.slotIndex);

    const slots = this.renderer.boardSlots();
    for (const pair of pairs) {
      const attacker = this.renderer.findBoardCard(pair.winner, pair.slotIndex);
      const slot = slots[pair.slotIndex] ?? slots[slots.length - 1];
      if (!attacker || !slot) continue;
      // The loser's card sits above/below the slot centre (player below,
      // adversary above), so the strike point is the slot centre offset
      // toward the losing side by the shared board-card offset.
      const aim = {
        x: slot.x,
        y: slot.y + (pair.loser === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
      };
      const battle = pair.battle;
      this.scheduleResolutionBeat(attackBeatOffset(pair.slotIndex), () => {
        this.animator.attackCard({
          attacker: attacker as unknown as RisingCardTarget,
          target: aim,
        });
        // Both sides' helpers step in behind their own champion on the same
        // beat (parent AC6). A helper that already left the board as a
        // contestant in its own slot contributes no move — the support rule
        // never removes a helper, but a removed card cannot slide.
        if (!battle) return;
        for (const side of ['player', 'adversary'] as const) {
          const support = side === 'player' ? battle.playerSupport : battle.adversarySupport;
          const moves = this.collectHelperTuckMoves(pair.slotIndex, side, support);
          if (moves.length > 0) {
            this.animator.tuckHelpers({ slotIndex: pair.slotIndex, moves });
          }
        }
      });
    }
  }

  /**
   * Resolve one side's support helpers into tuck moves against the settled
   * board (parent AC6).
   *
   * Each eligible helper recorded in {@link SupportBonus} is located by card
   * id on the **current** board (`findBoardCardAtSlot`, so an immediate
   * cascade's shift cannot target the wrong card) and given two positions: its
   * resting spot (`from`, its live sprite position) and a point just behind
   * the champion of the **same** side ({@link RISING_HELPER_TUCK_INSET_FRACTION}
   * of a card width short of the champion's centre). A helper no longer on the
   * board contributes no move. The move carries the helper's base strength so
   * the animator's badge never re-derives it (AC6: "with its base strength
   * visible").
   */
  private collectHelperTuckMoves(
    slotIndex: number,
    side: BoardSide,
    support: SupportBonus,
  ): HelperTuckMove[] {
    const slots = this.renderer.boardSlots();
    const slot = slots[slotIndex] ?? slots[slots.length - 1];
    if (!slot) return [];
    const champion = {
      x: slot.x,
      y: slot.y + (side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
    };
    const inset = RISING_CARD_W * RISING_HELPER_TUCK_INSET_FRACTION;
    const moves: HelperTuckMove[] = [];
    for (const helper of support.helpers) {
      const located = this.renderer.findBoardCardAtSlot(side, helper.cardId);
      if (!located) continue;
      // Tuck toward the champion from the helper's own side of the slot, so
      // an end slot's single helper peeks out from whichever side it sat on.
      const direction = located.slotIndex < slotIndex ? -1 : 1;
      moves.push({
        cardId: helper.cardId,
        strength: helper.strength,
        target: located.sprite as unknown as RisingCardTarget,
        from: { x: located.sprite.x, y: located.sprite.y },
        to: { x: champion.x + direction * inset, y: champion.y },
      });
    }
    return moves;
  }

  /**
   * Detach each contested losing card so it survives the resolution repaint
   * (RISE-0MVFSAUCT004YMMO AC4).
   *
   * Reads the contested pairs from the resolution exactly like
   * {@link scheduleAttackBeats}: a full board's face-offs, or a fill-triggered
   * resolution's **contested** slots only (an unopposed auto-win has no loser
   * to split). For each, the loser's sprite is detached from the renderer's
   * board sprite set via {@link TheRisingRenderer.detachBoardCard} — so the
   * imminent `applyState(after)` repaint ({@link TheRisingRenderer.clearBoard})
   * does not destroy it — and returned as a {@link DeferredLoser}, still
   * carrying its display label and half-card palette for the split. A
   * missing sprite (graceful degradation) is skipped: that pair keeps today's
   * panel-only presentation and never throws.
   *
   * Presentation only: rules state is never touched.
   */
  private captureContestedLosers(
    resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ): DeferredLoser[] {
    const losers: DeferredLoser[] = [];
    const battles: { slotIndex: number; side: BoardSide; cardId: string }[] = [];
    if (TheRisingTurnController.isFullResolution(resolution)) {
      for (const battle of resolution.faceOffs) {
        battles.push({
          slotIndex: battle.slotIndex,
          side: battle.loser,
          cardId: battle.loserCardId ?? '',
        });
      }
    } else {
      for (const outcome of resolution.slots) {
        if (!outcome.contested || !outcome.loser) continue;
        battles.push({
          slotIndex: outcome.slotIndex,
          side: outcome.loser,
          cardId: outcome.loserCardId ?? '',
        });
      }
    }
    const slots = this.renderer.boardSlots();
    for (const battle of battles) {
      const slot = slots[battle.slotIndex] ?? slots[slots.length - 1];
      const sprite = this.renderer.detachBoardCard(battle.side, battle.slotIndex);
      if (!sprite || !slot) continue;
      const spirit =
        battle.side === 'player'
          ? this.rosterById.get(battle.cardId)
          : this.adversaryById.get(battle.cardId);
      losers.push({
        slotIndex: battle.slotIndex,
        side: battle.side,
        sprite,
        label: spirit?.name ?? battle.cardId,
        halfColour: battle.side === 'player' ? RISING_SPIRIT_BG : RISING_ADVERSARY_BG,
      });
    }
    return losers;
  }

  /**
   * Schedule each deferred loser's split/dissolve at its own pair's beat
   * (RISE-0MVFSAUCT004YMMO AC3/AC5).
   *
   * The beat starts just after the pair's slash (see {@link splitBeatOffset})
   * and completes before that slot's panel reveals, so the whole pair
   * (attack + split/dissolve) fits the per-slot budget. The split uses the
   * loser's own card centre (the slot centre offset by the shared board-card
   * offset, player cards below, adversary above — no hardcoded positions).
   * Error-free degradation: a missing sprite was already skipped at capture.
   */
  private scheduleLoserSplits(losers: readonly DeferredLoser[]): void {
    const slots = this.renderer.boardSlots();
    for (const loser of losers) {
      const slot = slots[loser.slotIndex] ?? slots[slots.length - 1];
      if (!slot) continue;
      const centre = {
        x: slot.x,
        y: slot.y + (loser.side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
      };
      this.scheduleResolutionBeat(splitBeatOffset(loser.slotIndex), () => {
        this.animator.splitAndDissolveCard({
          target: loser.sprite as unknown as RisingCardTarget,
          centre,
          label: loser.label,
          halfColour: loser.halfColour,
        });
      });
    }
  }

  /**
   * Run a beat of the gated end-of-round timeline, or immediately under
   * reduced motion (AC5). Presentation only — never mutates rules state.
   */
  private scheduleResolutionBeat(offset: number, fn: () => void): void {
    if (this.animator.reducedMotion) {
      fn();
      return;
    }
    this.scene.time.delayedCall(offset, fn);
  }

  /**
   * Queue the end-of-round continuation — the transcript recording and the
   * `onRoundCompleted` / `onSpiritTurnSettled` / `onGameEnd` callbacks — until
   * the gated presentation completes (AC2). The resolution callers set it
   * before the resolution is committed; the final beat of
   * {@link applyBoardResolution} consumes it exactly once.
   */
  private deferResolutionContinuation(continuation: () => void): void {
    this.pendingResolutionContinuation = continuation;
  }

  /**
   * Beat 4 of the gated presentation: the clock advance and the VP pops.
   *
   * Fires exactly once per resolution at the totals beat (AC1). Every pop
   * plays its SFX through SoundManager/safePlaySound — audible even under
   * reduced motion (AC5).
   */
  private popResolutionTotals(
    after: RisingState,
    resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ): void {
    this.animator.popClockAdvance(after.clock, {
      x: this.renderer.clockText.x,
      y: this.renderer.clockText.y + 18,
    });
    // Total VP pops (player and adversary) fire exactly once per resolution.
    if (resolution.playerVpGained > 0) {
      this.animator.popVp(resolution.playerVpGained, 'player', {
        x: this.renderer.playerVpText.x,
        y: this.renderer.playerVpText.y + 18,
      });
    }
    if (resolution.adversaryVpGained > 0) {
      this.animator.popVp(resolution.adversaryVpGained, 'adversary', {
        x: this.renderer.adversaryVpText.x,
        y: this.renderer.adversaryVpText.y + 18,
      });
    }
  }

  /**
   * Record a resolution's transcript (AC3): one face-off per slot, the death
   * sweep, the clock advance — and, once the match ends, the game-end event
   * and the finalized result.
   */
  private recordResolutionTranscript(
    turn: number,
    beforeClock: number,
    resolved: { next: RisingState; resolution: BoardFaceOffResolution | FillTriggeredResolution; contested: BoardFaceOffResolution | null; deathSweptIds: readonly string[]; gameOver: boolean },
    direction: 'player-play' | 'adversary-play',
  ): void {
    // A fill-triggered (side-full grace) resolution exposes only the contested
    // battles as face-offs today; recording each unopposed auto-win event is
    // owned by the persistence/transcript child (RISE-0MVCQUE3U003KEAA, AC7).
    // Until then the surviving contested record plus the board-swept/clock
    // events keep the transcript closure correct for the grace path.
    const battleResolution =
      resolved.contested ??
      (TheRisingTurnController.isFullResolution(resolved.resolution)
        ? resolved.resolution
        : null);
    if (battleResolution) {
      // One record-and-emit call: the transcript closure plus one `face-off`
      // per contested slot, the derived `vp-awarded`s and the `board-swept`,
      // all at the resolution commit point (never from the gated reveal).
      this.eventLog.boardResolution(
        turn,
        battleResolution,
        resolved.next.clock,
        resolved.deathSweptIds,
        direction,
        resolved.next.playerVp,
        resolved.next.adversaryVp,
      );
    }
    this.eventLog.clockAdvanced(
      turn,
      beforeClock,
      resolved.next.clock,
      resolved.next.clock - beforeClock,
    );
    if (resolved.gameOver) {
      this.eventLog.gameEnd(resolved.next);
      this.transcript?.finalize(this.transcript.buildResult(resolved.next));
    }
  }

  /**
   * Run the resolution's **presentation** callbacks (`onRoundCompleted`, the
   * game-result animation and `onGameEnd`).
   *
   * Kept separate from {@link recordResolutionTranscript} so the events are
   * recorded and emitted at the rules commit while the callbacks stay on the
   * gated presentation's final beat (AC2/AC3): a skipped or reduced-motion
   * sequence can never lose an event, and the next round still cannot begin
   * mid-play.
   */
  private completeResolutionPresentation(resolved: {
    next: RisingState;
    gameOver: boolean;
  }): void {
    this.onRoundCompleted?.(resolved.next);
    if (resolved.gameOver) {
      this.animator.playGameResult(
        resolved.next.playerVp >= resolved.next.adversaryVp ? 'won' : 'lost',
      );
      this.onGameEnd?.(resolved.next);
    }
  }

  /**
   * Fly a **copy** of each slot's winning card into its side's VP counter
   * (AC2).
   *
   * Launched by the gated end-of-round timeline once every slot reveal has
   * landed and held; the flight's own reveal→flight gap then starts the travel
   * on the fly-in beat, so the sequence reads per-slot reveals → flight →
   * landing (AC1). The
   * flight itself is presentation only: the rules state and the VP totals
   * were settled by {@link applyBoardResolution} before this runs — the
   * losers' split/dissolve already played at each pair's beat and the VP
   * counter reflecting the award (AC3) are independent of the animation.
   *
   * **The board card is never consumed.** A face-off winner stays in play
   * (`RisingState.board` keeps it), so the flight animates a disposable copy
   * built by {@link TheRisingRenderer.createVpFlightGhost} and destroys only
   * that copy on landing; the survivor stays visible at its slot for the rest
   * of the match instead of vanishing at the end of the round and being
   * repainted by the next placement (RISE-0MVNPPH0L006M86F AC1/AC2/AC4). A
   * winner with no card left on the board — the death sweep removed it — has
   * no copy to fly and nothing extra to tidy (AC3).
   *
   * Reduced motion snaps the copy invisible immediately (`flyToVpCounter`),
   * so the survivor is never destroyed on that path either (AC5); both the
   * reveal and the flight use fixed durations so tests can await the sequence
   * deterministically.
   */
  private flyWinningCardsToVpCounters(
    resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ): void {
    // Capture the winning slots synchronously from the resolution data: the
    // resolved board was repainted when the resolution committed, and the
    // gated timeline holds the auto adversary round back until the final beat,
    // so the copies are built from the settled board either way.
    const winners: { winner: BoardSide; slotIndex: number }[] = [];
    if (TheRisingTurnController.isFullResolution(resolution)) {
      for (const battle of resolution.faceOffs) {
        winners.push({ winner: battle.winner, slotIndex: battle.slotIndex });
      }
    } else {
      // Fill-triggered (grace): every slot with a winner — contested battles
      // and unopposed auto-wins alike — flies to its side's VP counter.
      for (const outcome of resolution.slots) {
        if (outcome.winner) {
          winners.push({ winner: outcome.winner, slotIndex: outcome.slotIndex });
        }
      }
    }
    // Present the flight: under reduced motion snap/hide immediately (AC1,
    // the reduced-motion feature) — no travel, no tween, no reveal gap; under
    // full motion wait for the reveal, then fly each copy to its VP counter
    // (AC2 full-motion path). The copy is built here rather than up front so
    // no duplicate card sits on the board while the reveals are still landing.
    const fly = (): void => {
      for (const entry of winners) {
        const ghost = this.renderer.createVpFlightGhost(entry.winner, entry.slotIndex);
        if (!ghost) continue;
        const counter =
          entry.winner === 'player'
            ? this.renderer.playerVpText
            : this.renderer.adversaryVpText;
        this.animator.flyToVpCounter(
          ghost as unknown as RisingCardTarget,
          { x: counter.x, y: counter.y },
          () => {
            ghost.destroy();
          },
        );
      }
    };
    if (this.animator.reducedMotion) {
      fly();
      return;
    }
    this.scene.time.delayedCall(RISING_REVEAL_LANDING_GAP, fly);
  }

  /** Fade out every board card that was removed by the resolution/sweep. */
  private sweepAwayRemoved(before: RisingState, after: RisingState): void {
    const survivors = new Set<string>();
    after.board.forEach((_slot, index) => {
      for (const member of stackMembers(after.board, index, 'player')) {
        survivors.add(member.spiritId);
      }
      for (const member of stackMembers(after.board, index, 'adversary')) {
        survivors.add(member.adversaryId);
      }
    });
    before.board.forEach((_boardSlot, slot) => {
      const lostPlayer = stackMembers(before.board, slot, 'player').some(
        (member) => !survivors.has(member.spiritId),
      );
      if (lostPlayer) {
        const sprite = this.renderer.findBoardCard('player', slot);
        if (sprite) {
          this.animator.sweepCard(sprite as unknown as Phaser.GameObjects.Container);
        }
      }
      const lostAdversary = stackMembers(before.board, slot, 'adversary').some(
        (member) => !survivors.has(member.adversaryId),
      );
      if (lostAdversary) {
        const sprite = this.renderer.findBoardCard('adversary', slot);
        if (sprite) {
          this.animator.sweepCard(sprite as unknown as Phaser.GameObjects.Container);
        }
      }
    });
  }

  /**
   * Paint the per-slot resolution feedback on every resolved slot (AC1).
   *
   * Each battling slot gets a visible face-off indication — both sides' total
   * strength, a divider, the winning side highlighted and a `+N VP` badge —
   * driven purely by the resolution data. On a **fill-triggered** (side-full
   * grace) resolution every unopposed auto-win slot additionally gets an
   * `AUTO WIN +N VP` badge (RISE-0MVCG55LR0095AJJ AC3). The former
   * data-only `faceOff` marker is retained on each winning card as a
   * compatibility seam for tests/tooling (AC3); the visible indication is
   * revealed through the animator (reduced-motion aware) and cleared once
   * the presentation settles (AC5).
   *
   * The panels are **not** painted together: each resolved slot is scheduled
   * on its own reveal beat (`REVEAL_OFFSET + slot × interval`), so the
   * battle results play out one at a time and stay on screen long enough to
   * read (re-paced RISE-0MVCFXSLO003GV6K).
   */
  private paintResolutionFeedback(
    before: RisingState,
    resolution: BoardFaceOffResolution | FillTriggeredResolution,
  ): void {
    // A painter per resolved slot: it creates the indicator (and the
    // compatibility marker) exactly when its beat lands. Building the paint
    // closures up front keeps the ordering deterministic; the renderer work
    // is deferred to the reveal beat so each slot appears as it is read.
    const painters: Array<
      () => FaceOffIndicationView | AutoWinIndicationView | undefined
    > = [];
    if (TheRisingTurnController.isFullResolution(resolution)) {
      for (const battle of resolution.faceOffs) {
        const winnerSide: 'player' | 'adversary' = battle.winner;
        const gainedVp = battle.winner === 'player' ? battle.playerVp : battle.adversaryVp;
        painters.push(() => {
          this.renderer.setBoardFaceOffMarker(winnerSide, battle.slotIndex, {
            won: true,
            gainedVp,
            slotIndex: battle.slotIndex,
          });
          return this.renderer.showFaceOffIndication(battle);
        });
      }
    } else {
      // Fill-triggered: derive the contested battle view from the same pure
      // end-of-board pipeline (it only ever contains the contested slots), so
      // contested slots reuse the face-off indication and auto-win slots get
      // the compact AUTO WIN badge.
      const contestedBySlot = new Map(
        resolveBoardFaceOffs(this.toLoopBoard(before)).faceOffs.map((battle) => [battle.slotIndex, battle] as const),
      );
      for (const outcome of resolution.slots) {
        if (!outcome.winner) continue;
        const winnerSide: 'player' | 'adversary' = outcome.winner;
        const gainedVp =
          winnerSide === 'player' ? outcome.playerVp : outcome.adversaryVp;
        if (outcome.contested) {
          const battle = contestedBySlot.get(outcome.slotIndex);
          if (!battle) continue;
          painters.push(() => {
            this.renderer.setBoardFaceOffMarker(winnerSide, outcome.slotIndex, {
              won: true,
              gainedVp,
              slotIndex: outcome.slotIndex,
            });
            return this.renderer.showFaceOffIndication(battle);
          });
        } else {
          painters.push(() => {
            this.renderer.setBoardFaceOffMarker(winnerSide, outcome.slotIndex, {
              won: true,
              gainedVp,
              slotIndex: outcome.slotIndex,
            });
            return this.renderer.showAutoWinIndication(
              outcome.slotIndex,
              winnerSide,
              gainedVp,
            );
          });
        }
      }
    }
    // Reveal each painted panel on its own beat, one resolved slot at a
    // time; the overlay is cleared by the fly-in beat (AC5). Reveals are
    // fire-and-forget on the presentation path — they never touch rules state.
    painters.forEach((paint, index) => {
      this.scheduleResolutionBeat(
        RISING_END_ROUND_REVEAL_OFFSET + index * RESOLUTION_SLOT_REVEAL_INTERVAL,
        () => {
          const indication = paint();
          if (indication) {
            this.animator.revealFaceOffIndication(indication.container);
          }
        },
      );
    });
  }

  // ── Adversary turn (one round) ───────────────────────────

  /**
   * Run the adversary's turn of the round.
   *
   * The adversary draws or places under the same cap by a deterministic policy
   * (`playAdversaryRound`). When its play fills the shared board, the
   * end-of-board resolution runs immediately; otherwise the round settles back
   * to the idle phase so the player can act again.
   *
   * The auto adversary continuation is held back by the controller gate while
   * an end-of-round presentation plays (AC3): the scene's `onSpiritTurnSettled`
   * only fires at the final beat, so this branch is defensive — a direct call
   * during the sequence is refused rather than repainting over the beats.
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
        close: null,
        discard: null,
      };
    }
    const state = this.getState();
    // The immediate face-off mechanics (`progressiveFaceOff` /
    // `instantFaceOff`, RISE-0MVM8CS9S004ADDS): the adversary's placement
    // can contest a slot immediately, so its round runs through the immediate
    // cascade instead of the grace/board-resolution pipeline.
    if (this.isProgressiveMechanic()) {
      return this.startProgressiveAdversaryTurn();
    }
    // Grace is placement-only for **both** sides (RISE-0MVCG55LR0095AJJ AC2):
    // when the player fills its side first the adversary takes one final
    // placement before the round resolves. The pure adversary policy's grace
    // gate (sibling RISE-0MVCQU9JJ0078ANX) enforces this too, and the
    // controller enforces it here as well (defensive, so the interactive loop
    // never asks for a draw during the adversary's grace turn), mirroring the
    // player's placement-only rule (AC6).
    if (state.phase === 'grace') {
      const forced = beginAdversaryTurn(state);
      if (!forced.result.legal) {
        // Ordered placement can leave the grace hand with **no** legal slot
        // (every hand card would reverse the adversary's row). The grace
        // turn's single final action is then the discard, which resolves the
        // round instead of stalling the match
        // (RISE-0MVLFNI8I004PK1B AC4).
        const fallback = playAdversaryRound(state);
        this.recordAdversaryRound(fallback);
        if (fallback.result.legal && fallback.state.phase === 'board-resolution') {
          this.resolveEndOfBoard(fallback.state, 'adversary-play');
        } else {
          this.applyState(fallback.state);
          this.onRoundCompleted?.(fallback.state);
        }
        return fallback;
      }
      const result: AdversaryRoundResult = {
        state: forced.state,
        result: forced.result,
        decision: 'place',
        draw: null,
        play: forced,
        close: null,
        discard: null,
      };
      if (forced.state.phase === 'board-resolution') {
        // The grace placement resolves the board: record/emit the action
        // before the resolution so the adversary's own play (and slot choice)
        // is visible in the feed, exactly once (parent AC3/AC5).
        this.recordAdversaryRound(result, forced.state);
        this.resolveEndOfBoard(forced.state, 'adversary-play');
        return result;
      }
      // Grace always ends the round (the final placement resolves the board);
      // a grace-phase placement that somehow settled stays as-is.
      this.applyState(forced.state);
      this.onRoundCompleted?.(forced.state);
      return result;
    }
    const result = playAdversaryRound(state);
    if (!result.result.legal) {
      return result;
    }
    if (result.state.phase === 'board-resolution') {
      // A board-filling adversary placement: record/emit the action before the
      // resolution (parent AC3/AC5), never only its effects.
      this.recordAdversaryRound(result, result.state);
      this.resolveEndOfBoard(result.state, 'adversary-play');
      return result;
    }
    // Settle the round back to idle (the v4 state machine keeps `draw`/`place`/
    // `discard` until an `end-turn`), so the player's next action is legal.
    let settled = result.state;
    if (settled.phase === 'draw' || settled.phase === 'place' || settled.phase === 'discard') {
      const ended = transition(settled, { type: 'end-turn' });
      settled = ended.state;
    }
    this.applyState(settled);
    this.recordAdversaryRound(result);
    // A draw turn animates the drawn card flying from the adversary deck
    // centre into its hand (face-down, no flip — AC3). Place turns are
    // unchanged.
    this.animateAdversaryDraw(result);
    this.onRoundCompleted?.(settled);
    return result;
  }

  /**
   * Animate the adversary's drawn card, when this round was a draw turn
   * (RISE-0MVCFRD8I007Z1W3 AC3). No-op for place turns and missing ids.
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

  /** Record the adversary's play, draw, discard and clock events when present. */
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
        state.clock,
        play.slotIndex ?? undefined,
      );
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
    if (result.close?.clock) {
      this.eventLog.clockAdvanced(
        state.turn,
        result.close.clock.previousYear,
        result.close.clock.newYear,
        result.close.clock.step,
      );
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
  // layer, so no arithmetic or cadence code forks here. `latestDeath` never
  // enters any of this — its fill/grace/resolve/clock/sweep flow is unchanged.

  /** Whether the resolved progression mechanic is the immediate face-off cadence. */
  private isProgressiveMechanic(): boolean {
    return IMMEDIATE_FACE_OFF_MECHANICS.has(getProgressionMechanic());
  }

  /**
   * Resolve the immediate contests a placement formed and settle the round.
   *
   * The pure rules layer ({@link resolveImmediateFaceOffs}) decides every step;
   * the controller only folds the per-step records into the state through the
   * additive `resolve-slot` / `shift-timeline` events (the rules state settles
   * immediately). `resolve-slot` also folds each step's **disposals** into the
   * owner's zones, so under `instantFaceOff` the winner's deck-bottom and the
   * loser's discard entry are part of the same all-or-nothing fold. After the
   * cascade the new end condition is evaluated
   * ({@link evaluateProgressiveEndCondition}): when it holds the state settles
   * to `game-over`, otherwise the legacy grace / board-resolution phases are
   * bypassed and the round returns to `idle` — a full side simply cannot place
   * more, and the match continues until the end condition.
   */
  private resolveProgressiveCascade(
    placedState: RisingState,
    placement: ImmediatePlacement,
    direction: 'player-play' | 'adversary-play',
  ): ProgressiveCascade {
    const resolution = resolveImmediateFaceOffs(
      stateBoardToLoopBoard(placedState),
      placement,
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
    const evaluation = evaluateProgressiveEndCondition(next);
    if (evaluation.over) {
      return {
        next: { ...next, phase: 'game-over', gameOver: true },
        resolution,
        evaluation,
        over: true,
      };
    }
    return { next: this.settleProgressivePhase(next), resolution, evaluation, over: false };
  }

  /**
   * Normalize the legacy round phases out of the immediate face-off loop.
   *
   * A placement (or discard) can leave the pure state in `grace` / `discard` /
   * `place` because the v4 machine still models the retired end-of-board
   * cadence. Under the conveyor mechanic there is no grace turn and no
   * board-resolution round: the action simply settles back to `idle` so the
   * other side may act. The clock is never touched (bypassed, not corrupted).
   */
  private settleProgressivePhase(state: RisingState): RisingState {
    let next = state;
    if (next.phase === 'grace' || next.phase === 'board-resolution') {
      next = { ...next, phase: 'idle' };
    }
    if (next.phase === 'draw' || next.phase === 'place' || next.phase === 'discard') {
      const ended = transition(next, { type: 'end-turn' });
      if (ended.result.legal) return ended.state;
    }
    return next;
  }

  /**
   * Evaluate the immediate face-off end condition after a non-cascade action
   * (a draw or a discard) and settle the round. A draw can push the drawing
   * side's hand to the cap while the opponent holds the last slot, so this runs
   * after **every** action — the unchanged `progressiveFaceOff` end condition
   * (one side holds the last slot and the other cannot draw or place), reused
   * for `instantFaceOff` (parent AC6).
   */
  private applyProgressiveEndCheck(state: RisingState): {
    readonly state: RisingState;
    readonly over: boolean;
    readonly evaluation: ProgressiveEndConditionEvaluation;
  } {
    const evaluation = evaluateProgressiveEndCondition(state);
    if (evaluation.over) {
      return {
        state: { ...state, phase: 'game-over', gameOver: true },
        over: true,
        evaluation,
      };
    }
    return { state: this.settleProgressivePhase(state), over: false, evaluation };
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
      clock: placedState.clock,
    });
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
   * snaps (AC5); the gate releases on the derived final beat.
   *
   * The **disposal** (`instantFaceOff`) adds no beat of its own: both resolved
   * cards leave the board in the settled repaint, so the per-step beat is the
   * last time they are on stage and the owner's discard pile / draw-deck count
   * present the new zone immediately afterwards, on the renderer's existing
   * state-driven surfaces (no new SFX, no new animation). The
   * `card-disposal` transcript events are the assertable record of where each
   * card went.
   */
  private presentProgressiveCascade(
    beforeCascade: RisingState,
    cascade: ProgressiveCascade,
    onContinue: () => void,
  ): void {
    this.lastImmediateResolution = cascade.resolution;
    const steps = cascade.resolution.steps;
    if (steps.length === 0) {
      onContinue();
      return;
    }

    this.resolutionSequenceActive = true;
    this.deferResolutionContinuation(onContinue);

    if (steps.some((step) => step.shifted)) {
      this.renderer.showTimelineShiftIndication();
      this.slideTimelineShift(beforeCascade, cascade.next);
    }

    steps.forEach((step, index) => {
      this.scheduleResolutionBeat(cascadeStepOffset(index), () => {
        this.paintCascadeStep(step, cascade.next);
      });
    });

    this.scheduleResolutionBeat(cascadeReleaseOffset(steps.length), () => {
      this.renderer.clearFaceOffIndications();
      this.resolutionSequenceActive = false;
      const continuation = this.pendingResolutionContinuation;
      this.pendingResolutionContinuation = null;
      continuation?.();
      this.onResolutionSequenceReleased?.();
    });
  }

  /**
   * Paint one cascade step: the face-off indication, the slot-0 both-card
   * indication and the fight beat (AC1).
   *
   * The attacker sprite is resolved against the **settled** board by card id
   * (a later shift may have moved or removed the winner), so a removed winner
   * simply skips the attack travel while its indication and VP award still
   * present. Presentation only: no rules state is touched.
   */
  private paintCascadeStep(step: ImmediateFaceOffStep, settled: RisingState): void {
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
      playerBonus: step.playerBonus,
      adversaryBonus: step.adversaryBonus,
      playerSupport: step.playerSupport,
      adversarySupport: step.adversarySupport,
      playerTotal: step.playerTotal,
      adversaryTotal: step.adversaryTotal,
      tie: step.tie,
      winner: step.winner,
      loser: step.loser,
      loserCardId: step.loserCardId,
      playerVp: step.playerVp,
      adversaryVp: step.adversaryVp,
    };
    const indication = this.renderer.showFaceOffIndication(battle);
    if (indication) {
      this.animator.revealFaceOffIndication(indication.container);
    }

    let bothCard: BothCardVpIndicationView | undefined;
    if (step.bothCardVp) {
      bothCard = this.renderer.showBothCardVpIndication(
        step.slotIndex,
        step.winner,
        step.ownStrengthVp,
      );
      if (bothCard) {
        this.animator.revealFaceOffIndication(bothCard.container);
      }
    }

    const winnerId = step.winner === 'player' ? step.playerId : step.adversaryId;
    const winnerSlot = settled.board.findIndex((_slot, index) =>
      step.winner === 'player'
        ? topOfStack(settled.board, index, 'player')?.spiritId === winnerId
        : topOfStack(settled.board, index, 'adversary')?.adversaryId === winnerId,
    );
    const attacker = winnerSlot >= 0
      ? this.renderer.findBoardCard(step.winner, winnerSlot)
      : undefined;
    const slotCentre = this.renderer.boardSlots()[step.slotIndex];
    const target = slotCentre
      ? {
          x: slotCentre.x,
          y: slotCentre.y + (step.loser === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
        }
      : undefined;
    this.animator.playCascadeStep({
      stepIndex: 0,
      winnerSide: step.winner,
      bothCardVp: step.ownStrengthVp,
      ...(attacker ? { attacker: attacker as unknown as RisingCardTarget } : {}),
      ...(target ? { target } : {}),
      ...(slotCentre ? { vpAt: { x: slotCentre.x, y: slotCentre.y - RISING_BOARD_CARD_OFFSET } } : {}),
    });

    // The support helpers step in behind the contested card on this same beat
    // (parent AC6), for both sides, using the ids/strengths from the step's
    // record and the settled board for their positions. Helpers already gone
    // (a slot-0 shift or their own contest) simply contribute no move.
    for (const side of ['player', 'adversary'] as const) {
      const support = side === 'player' ? step.playerSupport : step.adversarySupport;
      const moves = this.collectHelperTuckMoves(step.slotIndex, side, support);
      if (moves.length > 0) {
        this.animator.tuckHelpers({ slotIndex: step.slotIndex, moves });
      }
    }
  }

  /**
   * Slide every surviving board card one slot left after a slot-0 shift
   * (AC1).
   *
   * The settled board was already repainted, so each surviving card's sprite
   * sits at its post-shift slot; its pre-cascade slot comes from the state the
   * cascade started from, which is where the slide starts. Cards that did not
   * move (including the newly placed one when its slot was untouched by the
   * shift) are left resting.
   */
  private slideTimelineShift(beforeCascade: RisingState, settled: RisingState): void {
    const oldSlots = new Map<string, number>();
    beforeCascade.board.forEach((_slot, index) => {
      for (const member of stackMembers(beforeCascade.board, index, 'player')) {
        oldSlots.set(`player:${member.spiritId}`, index);
      }
      for (const member of stackMembers(beforeCascade.board, index, 'adversary')) {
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
        const sprite = this.renderer.findBoardCard(entry.side, index);
        const from = slotCentres[oldSlot];
        if (!sprite || !from) continue;
        moves.push({
          target: sprite as unknown as RisingCardTarget,
          from: {
            x: from.x,
            y: from.y + (entry.side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
          },
          to: { x: sprite.x, y: sprite.y },
        });
      }
    });
    this.animator.shiftTimelineCards(moves);
  }

  /**
   * Record and present the end of an immediate face-off match (AC1).
   *
   * Reuses the existing game-over/transcript surface: the `game-end` event and
   * the finalized result are recorded (synchronously, so the transcript can
   * never lose the ending), the win/loss sting plays and `onGameEnd` raises the
   * modal (whose copy comes from {@link risingEndStateCopy}). The outcome rule
   * is unchanged for `instantFaceOff`: most VP wins, a tie is a player win.
   */
  private finishProgressiveGame(state: RisingState): void {
    // Record and emit through the shared helper: the progressive path reaches
    // game end without the end-of-board resolution, so this is its only
    // `game-end` emission point.
    this.eventLog.gameEnd(state);
    this.transcript?.finalize(this.transcript.buildResult(state));
    this.animator.playGameResult(state.playerVp >= state.adversaryVp ? 'won' : 'lost');
    this.onGameEnd?.(state);
  }

  /**
   * Run one adversary round under the immediate face-off mechanics (`AC6`
   * support, both flags).
   *
   * The adversary plays through the same deterministic policy; when its
   * placement contests a slot the immediate cascade resolves and presents
   * exactly like the player's — under `instantFaceOff` its round's disposals
   * fold into `adversaryDiscard` / `adversaryDeck` and transcribe like the
   * player's. A draw or discard only settles the round and re-evaluates the
   * end condition. No grace turn, board resolution, clock advance or sweep is
   * ever entered.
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
      const cascade = this.resolveProgressiveCascade(
        result.state,
        { side: 'adversary', slotIndex: result.play.slotIndex },
        'adversary-play',
      );
      this.applyState(cascade.next);
      this.recordAdversaryRound(result);
      this.recordProgressiveTranscript(state.turn, result.state, cascade, 'adversary-play');
      this.presentProgressiveCascade(result.state, cascade, () => {
        if (cascade.over) {
          this.finishProgressiveGame(cascade.next);
          return;
        }
        this.onRoundCompleted?.(cascade.next);
      });
      return { ...result, state: cascade.next };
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
    if (!this.undoRedo.canUndo()) return false;
    this.historyReplay = true;
    let command: { description?: string } | undefined;
    try {
      command = this.undoRedo.undo();
    } finally {
      this.historyReplay = false;
    }
    this.selectedHandIndex = null;
    this.uiPhase = 'idle';
    this.eventLog.undone(command?.description);
    return true;
  }

  /** Redo the most recently undone play. Returns false when empty. */
  redo(): boolean {
    if (this.resolutionSequenceActive) return false;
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

  // ── Internals ───────────────────────────────────────────

  /** Notify the scene the player's action settled (draw or play). */
  private notifyTurnSettled(state: RisingState, _phase: string): void {
    this.onSpiritTurnSettled?.(state);
  }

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
          // Explains a vetoed pickup: while the end-of-round resolution plays,
          // the cards stay put and the player is told why.
          illegalReason: () =>
            this.resolutionSequenceActive
              ? 'The end-of-round resolution is still playing.'
              : undefined,
          onDrop: (payload) => {
            const dragged = payload.data as HandDragData | undefined;
            if (!dragged) return;
            const zone = payload.zoneData as RisingDropZoneData | undefined;
            if (zone === 'discard') {
              this.handleDiscardDrop(dragged.handIndex);
            } else if (typeof zone === 'number') {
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
    const zone = this.scene.add.zone(layout.drawDeck.center.x, layout.drawDeck.center.y, RISING_CARD_W, RISING_CARD_H);
    zone.setInteractive({ useHandCursor: true });
    zone.setName('draw-deck-zone');
    zone.on('pointerup', () => {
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
   * pixels): clicking the zone discards the selected hand card, and a dragged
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
    zone.on('pointerdown', () => this.handleDiscardZoneClick());

    this.dragManager?.registerDropZone({
      zone,
      data: 'discard' as const,
      canAccept: (payload) => {
        const dragged = payload.data as RisingDragData | undefined;
        if (!dragged) return false;
        return this.canAcceptDiscardDrop(dragged.spiritId);
      },
      // Explains a refused discard drop (the zone resolver wins over the
      // draggable's for dropped cards, see DragDropManager).
      illegalReason: (payload) => {
        const dragged = payload.data as RisingDragData | undefined;
        if (!dragged) return undefined;
        return this.discardRejectionReason(dragged.spiritId);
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

  /**
   * Rebuild the interactive board-slot zones (one per shared slot).
   */
  private rebuildBoardSlotZones(): void {
    this.clearBoardSlotZones();
    const centres = this.renderer.boardSlots();
    for (let slot = 0; slot < centres.length; slot += 1) {
      const position = centres[slot];
      const zone = this.scene.add.zone(position.x, position.y, RISING_CARD_W, RISING_CARD_H);
      zone.setRectangleDropZone(RISING_CARD_W, RISING_CARD_H);
      zone.setName(`board-slot-${slot}`);
      zone.on('pointerdown', () => this.handleBoardSlotClick(slot));

      this.dragManager?.registerDropZone({
        zone,
        data: slot,
        canAccept: (payload) => {
          const dragged = payload.data as RisingDragData | undefined;
          if (!dragged) return false;
          return this.canAcceptHandDrop(dragged.spiritId, slot);
        },
        // Explains a refused drop onto this slot (the zone resolver wins over
        // the draggable's for dropped cards, see DragDropManager).
        illegalReason: (payload) => {
          const dragged = payload.data as RisingDragData | undefined;
          if (!dragged) return undefined;
          return this.handDropRejectionReason(dragged.spiritId, slot);
        },
      });
      this.boardSlots.push(zone);
    }
  }

  /** Whether a dragged hand card may be dropped at a board slot. */
  private canAcceptHandDrop(spiritId: string, slotIndex: number): boolean {
    if (this.resolutionSequenceActive) return false;
    return this.handDropResult(spiritId, slotIndex).legal;
  }

  /**
   * The legality of dropping a hand card at a board slot, with the rules
   * layer's player-facing explanation for an illegal one.
   *
   * One legality source for the highlight path, the click path and the
   * drag-drop rejection reason (mirrors {@link canAcceptHandDrop}).
   */
  private handDropResult(spiritId: string, slotIndex: number): LegalityResult {
    const state = this.getState();
    if (!state.hand.includes(spiritId)) {
      return illegalAction('That card is no longer in hand.');
    }
    return applyPlay(state, spiritId, slotIndex).result;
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
   * The legality of discarding a hand card, with the rules layer's
   * player-facing explanation for an illegal one.
   */
  private discardResult(spiritId: string): LegalityResult {
    const state = this.getState();
    if (!state.hand.includes(spiritId)) {
      return illegalAction('That card is no longer in hand.');
    }
    return transition(state, { type: 'discard-spirit', spiritId }).result;
  }

  /**
   * The player-facing reason a hand-card discard was refused, or `undefined`
   * when the discard is legal.
   */
  private discardRejectionReason(spiritId: string): string | undefined {
    if (this.resolutionSequenceActive) {
      return 'The end-of-round resolution is still playing.';
    }
    const result = this.discardResult(spiritId);
    return result.legal ? undefined : result.reason;
  }

  /**
   * Whether a dragged hand card may be dropped onto the discard zone — the
   * same legality gate the click path uses, so the hand-drop path stays
   * legality-driven (RISE-0MVLJDY46000S9I7 AC3).
   */
  private canAcceptDiscardDrop(spiritId: string): boolean {
    if (this.resolutionSequenceActive) return false;
    return this.discardResult(spiritId).legal;
  }

  /**
   * The board slots that would legally accept the dragged card.
   */
  getValidDropSlots(data: RisingDragData): number[] {
    const slots: number[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      if (this.canAcceptHandDrop(data.spiritId, slot)) slots.push(slot);
    }
    return slots;
  }

  /** Destroy and unregister the current board-slot zones. */
  private clearBoardSlotZones(): void {
    for (const zone of this.boardSlots) {
      this.dragManager?.unregisterDropZone(zone);
      zone.destroy();
    }
    this.boardSlots = [];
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
  private rejectSpirit(spiritId: string, reason?: string): void {
    const sprite =
      this.renderer.findSpiritSprite('hand', spiritId) ??
      this.renderer.findSpiritSprite('board', spiritId);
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
  private toLoopBoard(state: RisingState): LoopBoard {
    return stateBoardToLoopBoard(state);
  }

  /**
   * Rebuild per-slot occupancy from a resolved/swept confirmed board.
   * Delegates to the pure {@link loopBoardToStateBoard} (shared with the rules
   * tests).
   */
  private fromLoopBoard(
    board: LoopBoard,
    current: readonly BoardSlot[],
  ): readonly BoardSlot[] {
    return loopBoardToStateBoard(board, current);
  }
}
