/**
 * TheRisingScene -- the Phaser scene shell for 1916: The Rising.
 *
 * Extends {@link CardGameScene} for the shared engine boilerplate (event
 * system, sound system, help/settings panels, menu button) and layers the
 * game-specific presentation on top:
 *
 *   - the SLL layout adapter ({@link createTheRisingLayout}) resolves every UI
 *     position from `src/layouts/rising.layout.json` — no hardcoded pixels;
 *   - the renderer ({@link TheRisingRenderer}) paints the draw deck, the shared
 *     board, the hand and the HUD;
 *   - the animator ({@link TheRisingAnimator}) animates card movement with
 *     shared SFX and reduced-motion support.
 *
 * The shared card art (`card_back`) is registered during
 * {@link TheRisingScene.preload} through the core library's card-asset helper
 * for core UI and other card games; the hands and deal overlay no longer use
 * it. Instead the game's own side backs are loaded from
 * `assets/games/the-rising/` — green for the player, orange for the adversary —
 * and every face-down card of a side (its draw pile, its hand and the player's
 * deal overlay) paints that side's back via `deckBackKey`. No back ever falls
 * back to Phaser's `__MISSING` placeholder.
 *
 * The scene is intentionally a *shell*: interaction (placement, drag-and-drop,
 * conversation) is layered on by later phases. It starts a session from a fresh
 * initial state — or, for a returning player, from an autosaved checkpoint
 * offered through the engine's built-in resume overlay — and autosaves after
 * every state-changing card action, so the tab can be closed and resumed
 * without losing progress.
 *
 * @module TheRisingScene
 */

import {
  CardGameScene,
  audioPathWithFallback,
} from '@ui/CardGameScene';
import {
  ensureCardTextureFallbacks,
  preloadCardAssets,
} from '@ui/CardTextureHelpers';
import { getReducedMotion } from '@ui/SettingsStore';
import { SaveLoadStore, createDefaultResumeOverlay } from '@core-engine';
import { TranscriptStore } from '@core-engine/transcript';
import { FONT_FAMILY, GAME_H, GAME_W } from '@ui/constants';
import { TooltipManager, createGameOverOverlay } from '@ui';
import {
  TheRisingRenderer,
  RISING_CARD_H,
  RISING_CARD_W,
  risingEndStateCopy,
  risingEndStateTitle,
} from './TheRisingRenderer';
import {
  scheduleAdversaryTurnStart,
  TheRisingAnimator,
} from './TheRisingAnimator';
import {
  THE_RISING_LAYOUT,
  createTheRisingLayout,
  type TheRisingLayout,
} from './TheRisingLayoutAdapter';
import {
  THERISING_AUDIO_NAMESPACE,
  THERISING_SFX_KEYS,
  RISING_CARD_TOOLTIP_HOVER_DELAY_MS,
  RISING_CARD_TOOLTIP_TOUCH_DELAY_MS,
  RISING_FACE_OFF_DIALOG_ACTION_HALF_SPACING,
  RISING_FACE_OFF_DIALOG_ACTION_INSET,
  RISING_FACE_OFF_DIALOG_BORDER,
  RISING_FACE_OFF_DIALOG_BOTTOM_MARGIN,
  RISING_FACE_OFF_DIALOG_DEPTH,
  RISING_FACE_OFF_DIALOG_FILL,
  RISING_FACE_OFF_DIALOG_HEIGHT,
  RISING_FACE_OFF_DIALOG_TITLE_INSET,
  RISING_FACE_OFF_DIALOG_WIDTH,
} from './TheRisingConstants';
import { preloadRisingSfx } from './TheRisingSfx';
import {
  ensurePortraitTextureFallbacks,
  preloadPortraitAssets,
} from './TheRisingPortraitAssets';
import {
  ensureDeckBackFallbacks,
  preloadDeckBackAssets,
} from './TheRisingDeckAssets';
import {
  ensureRisingArenaBackdrop,
  preloadRisingArenaBackdrop,
} from './TheRisingArenaBackdrop';
import {
  createFreshSessionState,
  type RisingState,
} from '../TheRisingState';
import {
  TheRisingTurnController,
  createEndTurnPressHandler,
  type FaceOffConfirmationRequest,
} from './TheRisingTurnController';
import { getTurnDraw } from '../TheRisingTurnDraw';
// The shared context menu is imported from the engine's precise module path
// (`@ui/ContextMenu`), not the `@ui` barrel: the engine's own node-safety note
// keeps the component off the barrel (its graph reaches the Phaser-bearing
// `Tooltip.ts`), and the game's headless specs follow the same precedent.
import { ContextMenuSceneController } from '@ui/ContextMenu';
import type { ContextMenuAction as EngineContextMenuAction } from '@ui/ContextMenu';
import {
  resolveContextMenuAction,
  toContextMenuViewRequest,
  type BoardStackMenuTarget,
  type ContextMenuDispatchCommand,
  type ContextMenuRequest,
  type HandCardMenuTarget,
} from '../TheRisingContextMenu';
import { installContextMenuPressGuard } from './TheRisingContextMenuPressGuard';
import { TheRisingTranscriptRecorder } from '../TheRisingTranscript';
import {
  checkAndResumeRisingSession,
  requestRisingAutosave,
  requestRisingClear,
} from '../TheRisingSaveLoad';
import { buildRisingHelpSections } from '../TheRisingHelpContent';
import {
  buildTheRisingDebugTools,
  resetRevealAdversaryHandToolState,
} from './debug/revealAdversaryTool';

/** The scene key used to register and start {@link TheRisingScene}. */
export const THERISING_SCENE_KEY = 'TheRisingScene';

/**
 * Catalogue metadata for the Game Selector.
 *
 * The GAME_INFO convention (see `scripts/vite-game-discovery-plugin.ts`) lets
 * a distribution build its game catalogue from config presets instead of a
 * hardcoded scene-registration array. `thumbnail` is relative to the game's
 * own asset root (`assets/<thumbnail>.png`).
 */
export const GAME_INFO = {
  id: 'the-rising',
  sceneKey: 'TheRisingScene',
  title: '1916: The Rising',
  description:
    'A commemorative solitaire timeline game. Meet the spirits of Irish history and lay their testimony in the correct chronological order to build a whole-timeline wall before the adversary can answer.',
  thumbnail: 'games/the-rising/thumbnail',
} as const;

// The help copy lives in `src/help-content.json`; the scene builds the
// sections at runtime via `buildRisingHelpSections`.
export { THERISING_HELP_SECTIONS } from '../TheRisingHelpContent';

/**
 * The 1916: The Rising scene.
 *
 * Game state lives on {@link risingState}; presentation objects are owned by
 * {@link renderer} and {@link animator}.
 */
export class TheRisingScene extends CardGameScene {
  /** The current game state (initialised in {@link create}). */
  public risingState!: RisingState;
  /** The resolved SLL layout for this scene. */
  public risingLayout!: TheRisingLayout;
  /** The board renderer (draw deck, timeline, hand, HUD). */
  public boardRenderer!: TheRisingRenderer;
  /** The card animator (deal, place, reject). */
  public animator!: TheRisingAnimator;
  /** The interactive turn controller (clicks, drag-and-drop, undo/redo). */
  public turnController!: TheRisingTurnController;
  /**
   * Epoch ms when the rules last settled (RISE-0MY63WWQP004FUXQ AC2). The
   * adversary turn's visible clock starts when the player's action settles;
   * the gap-filling thinking pause is sized against this stamp so motion
   * already shown between settle and the adversary seam adds no extra wait.
   */
  private playerActionSettledAtMs: number | null = null;
  /**
   * The single card tooltip manager every card face shares
   * (RISE-0MVN2CN56000P3BO). The renderer attaches it to each card; the
   * engine's `attachHudTooltipZone` helper reads it from the scene under this
   * exact name.
   */
  public tooltipManager?: TooltipManager;
  /**
   * The right-click menu's scene-lifecycle owner — the engine's shared component
   * (`@ui/ContextMenu`, RISE-0MWO84GB3005W79O, adopted by RISE-0MX231P5D002GSYL).
   *
   * Created alongside {@link tooltipManager} and destroyed with it on
   * shutdown, it owns the DOM overlay, the canvas-scoped native-menu
   * suppression and the event-time menu request a chosen action dispatches
   * against. The renderer reads its `isOpen` flag to keep the hover tooltip
   * from surfacing over it and calls `dismiss()` on a repaint.
   */
  public contextMenuView?: ContextMenuSceneController<HandCardMenuTarget | BoardStackMenuTarget>;
  /** The transcript recorder for this session. */
  public transcriptRecorder!: TheRisingTranscriptRecorder;
  /** The transcript persistence store. */
  public transcriptStore!: TranscriptStore;
  /** The shared save/load store backing end-of-turn checkpoints. */
  public saveStore!: SaveLoadStore;
  /**
   * The game-over modal, or `null` while the match is still in progress
   * (AC3). Created and shown by {@link handleGameOver} as a single
   * HUD-parented container holding the shared overlay's backdrop, centred
   * box, title, summary and `[ Play Again ]` / `[ Menu ]` actions
   * (RISE-0MVOHMQZX0070RPQ), so tests and the scene can observe and dismiss
   * the whole dialog as one unit.
   */
  public gameOverOverlay: Phaser.GameObjects.Container | null = null;
  /**
   * The `Initiate Face-Off?` confirmation dialog's single HUD-parented
   * container, or `null` while no gate is open (RISE-0MXUB0TD90093OOV).
   */
  private faceOffDialogRoot: Phaser.GameObjects.Container | null = null;
  /**
   * Scene-level pointerup fallback for the confirmation actions: a pointer
   * aimed at `Yes` / `No` settles the dialog even if another interactive
   * object wins the input sort.
   */
  private faceOffDialogPointerHandler: ((pointer: Phaser.Input.Pointer) => void) | null = null;
  /** Whether {@link startSession} has built the current session's objects. */
  private sessionStarted = false;
  /**
   * Settle notifications still owed to the session-boundary auto-draw inside
   * {@link startSession}, or `-1` when no session-boundary draw is in flight
   * (RISE-0MXN5P9N400284LC).
   *
   * A successful automatic draw settles **twice**: once at the commit (the
   * drawn state is applied) and again when the deal presentation completes
   * (which can land asynchronously under normal motion). Neither is a settled
   * player action, so both settles must skip the autosave — otherwise the
   * draw would overwrite the checkpoint the resume check is about to read,
   * and seed a brand-new session with one the overlay offers to "resume".
   * Counting the settles swallows both without suppressing a later real
   * action; a no-op auto-draw (flag off, mid-turn checkpoint, ...) settles
   * nothing and the finally block disarms the counter at once. The
   * round-boundary draw is never counted and autosaves normally.
   */
  private sessionBoundaryAutoDrawSettleCount = -1;
  /**
   * Whether the session-boundary auto-draw is gated pending the resume
   * decision (RISE-0MY63OT830083SLM AC1).
   *
   * Set in {@link create} before the fresh session is built (outside replay
   * mode) and released once the checkpoint check resolves: no valid checkpoint
   * or New Game → {@link releaseResumeGate} performs the deferred draw;
   * Resume → the gate is released and {@link startSession} rebuilds the
   * session under the controller's guard matrix. While it is `true` the fresh
   * session stands built but inert — no draw, no card animation, no opening
   * turn — so nothing acts behind the "Resume Saved Game?" dialog.
   */
  private resumeGatePending = false;
  /**
   * The fresh session's state object the gate was set for, or `null` once no
   * deferred draw is owed (RISE-0MY63OT830083SLM AC1).
   *
   * Every rules transition produces a new state object, so an identity match
   * at gate release proves the fresh session is still untouched and the
   * deferred opening draw applies; a rebuilt session or any state transition
   * in the meantime (e.g. a player action landing while the check resolved)
   * makes it stale and it draws nothing.
   */
  private resumeGateSession: RisingState | null = null;
  /**
   * The event-time menu request the open menu was painted from.
   *
   * The engine retains the request for its own routing, but hands the host only
   * the chosen descriptor back. Keeping the game's model-shaped request here is
   * what lets {@link resolveContextMenuAction} resolve the entry against the
   * entity the player actually pressed — and it is dropped with every close, so
   * a stale action can never dispatch.
   */
  private pendingContextMenuRequest: ContextMenuRequest | null = null;
  /**
   * The interim overlay press guard (RISE-0MX4IYV2L0004ZHG), or `null`.
   *
   * Removed on shutdown; it is deleted once the engine's `ui/ContextMenu`
   * consumes an entry press itself (CG-0MXGTEAXF006334J).
   */
  private releaseContextMenuPressGuard: (() => void) | null = null;

  constructor() {
    super({ key: THERISING_SCENE_KEY });
  }

  /**
   * Load the game's shared card art, deck-back and SFX assets.
   *
   * The shared card SVGs are registered via the core helper, at the rising
   * card size, so `card_back` is never Phaser's `__MISSING` green placeholder
   * for core UI and other card games that still paint it; the player's
   * selected card design is honoured by the helper. The game's own side backs
   * (green player / orange adversary) are loaded here too: they are what the
   * draw piles, both hands and the player's deal overlay paint, so a face-down
   * card always matches the deck it came from.
   *
   * Each SFX is loaded by {@link preloadRisingSfx} under the **namespace-scoped**
   * cache key (`the-rising:sfx-card-swap`) that `initSoundSystem` registers in
   * `create()`, against the game-specific audio path with the shared default
   * alongside, so a distribution that omits an optional SFX still resolves the
   * shared fallback. Loading under the bare logical key instead would make
   * every `SoundManager` `exists()` guard fail and mute the game
   * (RISE-0MWMQAPZO004JMH6). A key that loads nowhere is skipped by
   * `SoundManager` rather than throwing.
   */
  preload(): void {
    preloadCardAssets(this, RISING_CARD_W, RISING_CARD_H);

    // Load the two game-specific deck backs (green player / orange adversary)
    // under their own texture keys. They are the *only* backs a rising hand or
    // pile paints (`deckBackKey`), while the shared, design-selectable
    // `card_back` stays loaded for core UI and other card games.
    preloadDeckBackAssets(this, import.meta.env.BASE_URL);

    // Load every spirit/adversary portrait from the manifest under its
    // side-qualified texture key (`portrait-<side>-<cardId>`). The guard in
    // `create()` covers an asset-less/headless run.
    preloadPortraitAssets(this, import.meta.env.BASE_URL);

    // Load the full-screen arena backdrop (parent AC1): a committed black
    // image with a two-tone border, rasterised at the canonical viewport so
    // the renderer can stretch it to the live stage. The guard in `create()`
    // covers an asset-less/headless run.
    preloadRisingArenaBackdrop(this, import.meta.env.BASE_URL);

    preloadRisingSfx(this, audioPathWithFallback);
  }

  /**
   * Build the board: run the shared base setup, wire the sound system from
   * the event mapping and resolve the SLL layout, then start a session.
   *
   * The static setup (event system, sound, layout, help/settings panels and
   * undo/redo buttons) is session-independent. The session itself
   * is built by the reusable {@link startSession}: a fresh session starts
   * synchronously so a player with no checkpoint reaches the board immediately,
   * and the checkpoint check then runs asynchronously to offer the built-in
   * resume overlay (AC1/AC2). Replay mode never loads a checkpoint or shows
   * the overlay (AC4).
   */
  create(): void {
    // Shared engine setup: event system, HUD container, menu button.
    super.create();

    // Headless/asset-less guard: when the shared card SVGs could not be
    // fetched (a test harness, or a distribution without the shared assets),
    // generate lightweight `card_back`/face textures so any remaining shared
    // back use still paints a card back rather than Phaser's `__MISSING`
    // placeholder. This is a no-op once `preload()` loaded the real SVG art.
    ensureCardTextureFallbacks(this, RISING_CARD_W, RISING_CARD_H);

    // Deck-back guard: generate a colour-matched placeholder for either
    // game-specific pile back that did not load, so a pile never paints
    // Phaser's `__MISSING` texture. A no-op once the real SVGs are loaded.
    ensureDeckBackFallbacks(this);

    // Portrait guard: generate a placeholder texture for any portrait key that
    // did not load (headless/test harness, or a distribution without the
    // artwork) so no card face paints Phaser's `__MISSING` placeholder.
    ensurePortraitTextureFallbacks(this);

    // Arena backdrop guard: generate the deterministic black + two-tone border
    // stage when the committed asset did not load (headless test harness, or a
    // distribution without the artwork). A no-op once `preload()` loaded it.
    ensureRisingArenaBackdrop(this);

    // Sound system (skipped in replay mode, which renders silently).
    if (!this.replayMode) {
      this.initSoundSystem(Object.values(THERISING_SFX_KEYS), {
        'card:dealt': THERISING_SFX_KEYS.SPIRIT_DEAL,
        'card:placed': THERISING_SFX_KEYS.SPIRIT_PLACE,
        'card-flipped': THERISING_SFX_KEYS.SPIRIT_REVEAL,
        'ui-interaction': THERISING_SFX_KEYS.UI_CLICK,
        'turn-started': THERISING_SFX_KEYS.TURN_CHANGE,
      }, { namespace: THERISING_AUDIO_NAMESPACE });
    }

    // Resolve the SLL layout against the live viewport so the board adapts to
    // the actual canvas size (the adapter defaults to the canonical 1280×720).
    const viewport = this.resolveViewport();
    this.risingLayout = createTheRisingLayout(THE_RISING_LAYOUT, viewport);

    // End-of-turn checkpoint autosave (AC3).
    this.saveStore = new SaveLoadStore();

    // Undo/redo buttons reflect the placement history (AC5). They are created
    // once and their callbacks read the live controller.
    if (!this.replayMode) {
      this.initUndoRedoButtons(
        () => {
          this.turnController.undo();
          this.refreshUndoRedoButtonState();
        },
        () => {
          this.turnController.redo();
          this.refreshUndoRedoButtonState();
        },
      );
    }

    // Help and settings panels (skipped in replay mode). The help copy is
    // built from `src/help-content.json` with the live values so the text
    // never drifts from the rules constants (AC6). `hasTooltips: true` exposes
    // the standard Tooltips toggle now that cards carry a tooltip
    // (RISE-0MVN2CN56000P3BO).
    if (!this.replayMode) {
      this.initHelpPanel(buildRisingHelpSections());
      // Dev-only Debug Tools (RISE-0MVCFSM9B0019M8L): supplying a custom list
      // replaces the engine defaults, so the list re-includes the four engine
      // creators plus the game-side "Reveal AI Cards" toggle. Gated on
      // `import.meta.env.DEV` so the whole list — and this branch — is
      // tree-shaken from production bundles.
      const debugTools = import.meta.env.DEV ? buildTheRisingDebugTools() : [];
      this.initSettingsPanel(undefined, undefined, true, undefined, debugTools);
    }

    // The single card tooltip every face shares (RISE-0MVN2CN56000P3BO): the
    // engine's DOM overlay, held by the scene so the renderer can attach it to
    // each card. Created after the settings panel so the "Tooltips" preference
    // suppresses it, and outside the replay branch so replay renders tooltips
    // too (replay has no settings panel; the manager tolerates that).
    //
    // Hover intent (RISE-0MWNEACUU009KOTH): a tooltip appears only after the
    // pointer has rested on the same card face for the configured dwell — 1 s
    // with a mouse, 0.5 s for a touch press-and-hold — instead of flashing up
    // as the pointer sweeps across the hand or the board. Both values are host
    // configuration on the shared engine manager (whose own defaults stay 0 ms,
    // so every other TCE game is unaffected); they are **not** a user-facing
    // setting, and the existing Tooltips on/off toggle keeps working unchanged.
    // The renderer's hover router feeds the matching input type and keeps the
    // live pointer anchor (`syncCardTooltip`, `TheRisingCardTooltipDwell`).
    this.tooltipManager = new TooltipManager(this, this.settingsPanel, {
      delayMs: RISING_CARD_TOOLTIP_HOVER_DELAY_MS,
      touchDelayMs: RISING_CARD_TOOLTIP_TOUCH_DELAY_MS,
    });

    // The right-click menu (RISE-0MWO84GB3005W79O, RISE-0MX231P5D002GSYL): the
    // engine's shared `ui/ContextMenu` owns the overlay, the placement, the
    // focus/dismissal paths and the canvas-scoped native-menu suppression, and
    // its controller remembers the event-time request. It lives beside the
    // tooltip, so the menu and the hover overlay are created and destroyed as
    // one presentation pair (AC1/AC4/AC5). The `dismissTooltip` seam is the
    // renderer's single tooltip-dismissal path, so opening the menu supersedes
    // the hover overlay and closing it clears the dwell bookkeeping.
    this.contextMenuView = new ContextMenuSceneController<
      HandCardMenuTarget | BoardStackMenuTarget
    >({
      dismissTooltip: () => this.boardRenderer?.dismissCardTooltip(),
      // The engine performs no command resolution: it hands back the descriptor
      // the model supplied, and the game maps it to a dispatch command against
      // the event-time request it retained when it opened the menu.
      onAction: (action) => this.handleContextMenuAction(action),
    });
    // Scope the native-context-menu suppression to the game canvas only (AC2);
    // `attach` releases any previous listener first, and `shutdown` releases
    // this one so no handler survives a scene switch (AC3). A headless host
    // without a canvas is a no-op.
    this.contextMenuView.attach((this as unknown as { game?: Phaser.Game }).game?.canvas);
    // Interim host-side press consumption (RISE-0MX4IYV2L0004ZHG): the engine
    // release does not yet consume a press on its own entries, so Phaser's
    // window-level mouse handlers would still hit-test the card behind the
    // menu. The guard dies with the scene and is removed once the engine owns
    // it (CG-0MXGTEAXF006334J).
    this.releaseContextMenuPressGuard?.();
    this.releaseContextMenuPressGuard = installContextMenuPressGuard({
      isOpen: () => this.contextMenuView?.isOpen === true,
    });

    // AC1 (RISE-0MY63OT830083SLM): gate the session-boundary auto-draw until
    // the resume decision is made. The fresh session is still built
    // synchronously so the board is there immediately, but it must not act
    // (no draw, no opening turn) while the checkpoint check is in flight or
    // the resume dialog is up. Replay mode never checks checkpoints or draws.
    this.resumeGatePending = !this.replayMode;
    const freshState = this.createFreshState();
    this.resumeGateSession = this.resumeGatePending ? freshState : null;
    this.startSession(freshState);

    // A valid unfinished checkpoint offers the built-in resume overlay; with
    // none, the checkpoint check resolves to the fresh start and the deferred
    // opening draw runs (AC4). Replay mode never loads a checkpoint or shows
    // the overlay (AC4).
    if (!this.replayMode) {
      void this.offerResume();
    }
  }

  /**
   * Build (or rebuild) the session-dependent board for `state`.
   *
   * Extracted from {@link create} so a session can start from either a fresh
   * initial state or a restored checkpoint: it owns the transcript recorder,
   * board renderer, animator and turn controller, so calling it a second time
   * (on Resume) tears the previous session down first.
   */
  private startSession(state: RisingState): void {
    this.teardownSession();
    this.risingState = state;
    // A new/resumed session starts its own visible-turn clock
    // (RISE-0MY63WWQP004FUXQ).
    this.playerActionSettledAtMs = null;

    // Transcript recording (AC2): auto-saved to browser storage on every key
    // event. Skipped in replay mode, which renders silently.
    this.transcriptRecorder = new TheRisingTranscriptRecorder(state);
    this.transcriptStore = new TranscriptStore();
    if (!this.replayMode) {
      this.transcriptRecorder.attachAutoSave(this.transcriptStore);
    }

    // A new session always starts with the adversary hand hidden: reset the
    // session-scoped reveal toggle so a fresh/resumed session cannot inherit a
    // revealed hand from a previous one (RISE-0MVCFSM9B0019M8L AC4).
    resetRevealAdversaryHandToolState();
    this.boardRenderer = new TheRisingRenderer(
      this,
      state,
      this.risingLayout,
      this.soundManager,
      { createEndTurnButton: getTurnDraw() },
    );
    this.boardRenderer.refreshAll();

    this.animator = new TheRisingAnimator(this, this.soundManager);
    const reducedMotion = this.resolveReducedMotion();
    this.animator.reducedMotion = reducedMotion;
    // The renderer mirrors the flag so a mid-animation badge repaint is a no-op
    // under reduced motion (RISE-0MWBX02H2005S77V AC5).
    this.boardRenderer.reducedMotion = reducedMotion;

    // Interactive layer: draw/board/hand clicks, drag-and-drop and the
    // placement undo/redo history.
    this.turnController = new TheRisingTurnController({
      scene: this,
      renderer: this.boardRenderer,
      animator: this.animator,
      getState: () => this.risingState,
      setState: (next) => { this.risingState = next; },
      panel: this.hudContainer,
      transcript: this.transcriptRecorder,
      // The shared typed emitter the base scene already created and bridged
      // (parent AC1/AC2): the controller routes its record-and-emit helper
      // through `this.gameEvents`, so the dev "Game Events" feed sees every
      // significant action without a second logger.
      gameEvents: this.gameEvents,
      onStateSettled: (turn) => {
        // AC1/AC2 (RISE-0MY63WWQP004FUXQ): the adversary turn's visible clock
        // starts when the player's action settles — the gap-filling thinking
        // pause at the settle → adversary seam is measured from this stamp.
        this.playerActionSettledAtMs = Date.now();
        // AC3 (Q2A): the end-of-round checkpoint autosave fires on settle
        // (immediately), never on the delayed `onRoundCompleted`, so a quit
        // during the gated ~3-4s window never loses the resolved state. The
        // refresh also makes the undo/redo buttons reflect the resolution
        // gate: while `isResolutionSequencePlaying` is true the buttons show
        // disabled (AC4/Q1A).
        this.autosaveSettledSession();
        this.refreshUndoRedoButtonState();
        this.refreshEndTurnButtonState();
        this.emitStateSettled(turn, 'playing');
      },
      // AC1: the auto adversary turn starts only after the gated end-of-round
      // presentation releases — the controller defers `onSpiritTurnSettled`
      // to its final beat, so this callback is the scene's sequence-end
      // release gate.
      onSpiritTurnSettled: () => this.startAdversaryTurn(),
      onRoundCompleted: () => {
        // AC3 (Q2A): no autosave here — this fires at the *delayed* release,
        // after the settle event already persisted the resolved state.
        // AC1 (RISE-0MXN5P9N400284LC): the adversary's round has settled, so
        // this is the player-turn boundary — open the new turn with the
        // automatic draw (the controller's guard matrix decides whether it
        // draws; the seam skips replay mode).
        this.autoDrawForTurnBoundary();
      },
      onResolutionSequenceReleased: () => {
        // AC4 (Q1A): re-enable the undo/redo buttons once the gate releases.
        // Wired to the dedicated release hook (not `onRoundCompleted`) so a
        // `ResolveBoardCommand` redo — which replays the gate without a queued
        // continuation — also re-enables the buttons.
        this.refreshUndoRedoButtonState();
        this.refreshEndTurnButtonState();
      },
      onGameEnd: (state) => {
        // AC2: `onGameEnd` fires from the release beat of a match-ending
        // resolution, so the modal appears only after the final beat.
        this.handleGameOver(state);
      },
      // The card pointer wiring resolves a secondary-button press to a live
      // target and builds the menu model at event time; this sink paints it
      // through the engine's controller. A repaint or a shifted card therefore
      // cannot leave a stale menu behind (RISE-0MWO84GB3005W79O AC4/AC6).
      onContextMenu: (request) => this.showContextMenu(request),
      onFaceOffConfirmation: (request) => this.showFaceOffConfirmation(request),
    });
    this.turnController.attach();

    // Wire the HUD End turn button to the controller's pass (when the flag
    // created one) and initialise both HUD buttons from the settled state.
    this.boardRenderer.setEndTurnPressHandler(
      createEndTurnPressHandler(this.turnController, () =>
        this.refreshEndTurnButtonState(),
      ),
    );
    this.refreshUndoRedoButtonState();
    this.refreshEndTurnButtonState();
    this.emitStateSettled(this.risingState.turn, 'setup');
    // AC1/AC2 (RISE-0MXN5P9N400284LC): every session start — a fresh match, a
    // resumed checkpoint and Play Again — opens its first player turn with the
    // draw already done. The controller's guard matrix is the single source of
    // truth (the flag, the resolution gate, the phase, the per-turn key): a
    // resumed turn already parked in `draw` or a mid-turn checkpoint draws
    // nothing, and the seam skips replay mode. The session-boundary draw does
    // not autosave — see {@link sessionBoundaryAutoDrawSettleCount}.
    if (this.resumeGatePending) {
      // RISE-0MY63OT830083SLM AC1: the resume decision is still pending, so
      // the opening draw is deferred — {@link releaseResumeGate} performs it
      // once the checkpoint check resolves (no checkpoint, New Game, or the
      // failure fallback); Resume releases the gate and calls this method
      // again, so the resumed session draws under the guard matrix (AC3).
    } else {
      this.runSessionBoundaryAutoDraw();
    }
    this.sessionStarted = true;
  }

  /**
   * The one seam that asks the controller to open the current player turn
   * with its automatic draw (RISE-0MXN5P9N400284LC AC1–AC3).
   *
   * Called from a session start ({@link startSession}: a fresh match, a
   * resumed checkpoint and Play Again) and from the controller's
   * `onRoundCompleted` player-turn boundary. The controller's
   * `autoDrawForTurn` owns every rule — the turn-draw flag, the resolution
   * gate, in-flight presentations, the UI phase, game over, any non-idle phase
   * and the per-turn idempotence key — so the scene adds only the one rule it
   * owns: replay mode renders silently and never draws.
   */
  private autoDrawForTurnBoundary(): void {
    if (this.replayMode) return;
    this.turnController?.autoDrawForTurn();
  }

  /**
   * Run the session-boundary auto-draw with its settle-swallowing bookkeeping
   * (RISE-0MXN5P9N400284LC). The draw itself stays the controller's — this
   * seam only routes it and counts the two settles it owes so
   * {@link autosaveSettledSession} skips them (see
   * {@link sessionBoundaryAutoDrawSettleCount}). A no-op draw settles nothing
   * and the counter is disarmed at once.
   */
  private runSessionBoundaryAutoDraw(): void {
    this.sessionBoundaryAutoDrawSettleCount = 0;
    try {
      this.autoDrawForTurnBoundary();
    } finally {
      if (this.sessionBoundaryAutoDrawSettleCount === 0) {
        // Nothing drew, so no settle is owed: disarm immediately.
        this.sessionBoundaryAutoDrawSettleCount = -1;
      }
    }
  }

  /**
   * Release the pre-selection gate and perform the fresh session's opening
   * draw that was deferred while the resume check was in flight
   * (RISE-0MY63OT830083SLM AC1/AC2/AC4).
   *
   * Called from the checkpoint seam's `freshStart` — both when no checkpoint
   * exists and when the player chose New Game (the checkpoint has been cleared
   * by then) — and from the failure fallback. The controller's guard matrix
   * still decides whether anything draws. A scene that has shut down while the
   * check was in flight draws nothing.
   */
  private releaseResumeGate(): void {
    if (!this.resumeGatePending) return;
    this.resumeGatePending = false;
    const gatedSession = this.resumeGateSession;
    this.resumeGateSession = null;
    // Only the untouched fresh session the gate was set for still owes its
    // opening draw; a replaced session or a state transition since is stale.
    if (gatedSession === null || this.risingState !== gatedSession) return;
    if (!this.scene.isActive()) return;
    this.runSessionBoundaryAutoDraw();
  }

  /**
   * Offer to resume a saved checkpoint (AC1/AC2).
   *
   * Uses the game's session seam over the shared checkpoint manager: with a
   * checkpoint the built-in overlay offers Resume (rebuild the session from the
   * restored state) and New Game (clear the checkpoint and keep the fresh
   * session); with none, the fresh session already running stands. Storage
   * failures fall through to that fresh session.
   */
  private async offerResume(): Promise<void> {
    try {
      await checkAndResumeRisingSession(this.saveStore, {
        // No checkpoint, or the player chose New Game (the checkpoint was
        // cleared first): the fresh session built in `create()` stands, so
        // release the pre-selection gate and let it perform its deferred
        // opening draw (AC1/AC2/AC4).
        freshStart: () => this.releaseResumeGate(),
        // The player chose Resume: release the gate and rebuild the session
        // from the checkpoint — `startSession`'s session-boundary draw then
        // runs under the controller's guard matrix, the single source of
        // truth for whether a draw fires (AC3).
        resume: (state) => {
          this.resumeGatePending = false;
          this.resumeGateSession = null;
          this.startSession(state);
        },
        createOverlay: (state, onResume, onNewGame) => {
          // The checkpoint load is asynchronous: a scene shut down (or
          // destroyed) while it was in flight must never render an overlay.
          if (!this.scene.isActive()) return;
          createDefaultResumeOverlay(this, state, onResume, onNewGame);
        },
      });
    } catch {
      // Offering resume is best-effort: a failed check must never interrupt
      // play, so the fresh session that is already running stands — and its
      // deferred opening draw still runs (AC1/AC4).
      this.releaseResumeGate();
    }
  }

  /** A fresh initial session.
   *
   * Draws a fresh session seed so each new match — first boot, `[ Play Again ]`
   * and `New Game` — opens on a genuinely fresh shuffle (RISE-0MWJNYT28006UZFK).
   * `Resume` deliberately does not go through here: it restores the checkpoint's
   * saved state (and therefore its seed and deck orders) unchanged.
   */
  private createFreshState(): RisingState {
    return createFreshSessionState();
  }

  /**
   * Tear down the session-dependent objects built by {@link startSession}, so a
   * rebuild (Resume) leaves no duplicate display objects or input handlers
   * behind. Static setup (panels, undo/redo buttons, sound, layout) is
   * untouched.
   */
  private teardownSession(): void {
    if (!this.sessionStarted) return;
    // A live menu points at the previous session's cards, so close it before
    // those faces are destroyed (RISE-0MWO84GB3005W79O AC6/AC7). Dismissal (not
    // destroy) leaves the overlay and its listeners for the next session.
    this.contextMenuView?.dismiss();
    this.pendingContextMenuRequest = null;
    try {
      this.turnController.destroy();
    } catch {
      // The controller may be partially constructed if a build failed.
    }
    try {
      this.boardRenderer.destroy();
    } catch {
      // The renderer may be partially constructed if a build failed.
    }
    this.dismissGameOverOverlay();
    this.dismissFaceOffDialog();
    this.sessionStarted = false;
  }

  /** Destroy owned display objects and run the shared base cleanup. */
  shutdown(): void {
    if (this.tooltipManager) {
      try {
        this.tooltipManager.destroy();
      } catch {
        // The manager may be partially constructed if create() failed.
      }
      this.tooltipManager = undefined;
    }
    // The menu goes with the tooltip it sits beside (AC1), and its `destroy`
    // also removes the canvas `contextmenu` listener so none survives a scene
    // switch (AC3).
    if (this.contextMenuView) {
      try {
        this.contextMenuView.destroy();
      } catch {
        // The controller may be partially constructed if create() failed.
      }
      this.contextMenuView = undefined;
    }
    this.pendingContextMenuRequest = null;
    // The interim press guard (RISE-0MX4IYV2L0004ZHG) listens on the document,
    // so it must go with the menu that armed it — no handler survives a scene
    // switch, exactly like the canvas listener above.
    this.releaseContextMenuPressGuard?.();
    this.releaseContextMenuPressGuard = null;
    if (this.turnController) {
      try {
        this.turnController.destroy();
      } catch {
        // The controller may be partially constructed if create() failed.
      }
    }
    if (this.boardRenderer) {
      try {
        this.boardRenderer.destroy();
      } catch {
        // The renderer may be partially constructed if create() failed.
      }
    }
    this.dismissGameOverOverlay();
    this.dismissFaceOffDialog();
    this.shutdownBase();
  }

  // ── Helpers ─────────────────────────────────────────────

  private resolveViewport(): { width: number; height: number } {
    const width = this.scale?.width ?? GAME_W;
    const height = this.scale?.height ?? GAME_H;
    return {
      width: width > 0 ? width : GAME_W,
      height: height > 0 ? height : GAME_H,
    };
  }

  /**
   * The round loop: after a player action settles, the adversary draws or
   * places under the same cap (deterministic policy) and the round continues
   * until a board resolves (AC1).
   *
   * Only ever invoked from the controller's sequence-end release callback
   * (`onSpiritTurnSettled`), so the adversary round never begins before the
   * gated end-of-round presentation completes. Skipped in replay mode, when
   * the adversary side is out of cards, or when the gate is still holding
   * (belt-and-braces — the controller itself refuses mid-sequence calls).
   *
   * AC1–AC4 (RISE-0MY63WWQP004FUXQ): the seam is paced by a gap-filling
   * "thinking" pause — `max(0, floor − elapsed)` since the player's action
   * settled — so every adversary turn lasts at least
   * {@link RISING_ADVERSARY_TURN_MIN_DURATION_MS} end-to-end without stacking
   * on existing motion; reduced motion collapses the pause to zero. The seam
   * is decision-agnostic and presentation-only: the rules state has already
   * settled, so no rules outcome is gated.
   */
  private startAdversaryTurn(): void {
    if (this.replayMode) return;
    if (this.turnController.isResolutionSequencePlaying) return;
    const state = this.risingState;
    if (state.gameOver) return;
    if (state.adversaryDeck.length === 0 && state.adversaryHand.length === 0) return;
    const controller = this.turnController;
    scheduleAdversaryTurnStart({
      elapsedMs:
        this.playerActionSettledAtMs === null
          ? null
          : Date.now() - this.playerActionSettledAtMs,
      reducedMotion: this.animator.reducedMotion,
      delayedCall: (delayMs, fn) => this.time.delayedCall(delayMs, fn),
      startAdversaryTurn: () => {
        // The pause is presentation only: drop it if the session was rebuilt
        // (new match / resume) while the timer was in flight.
        if (this.turnController !== controller) return;
        controller.startAdversaryTurn();
      },
    });
  }

  /**
   * Show the game-over modal and clear the finished session's checkpoint
   * (AC3/AC4).
   *
   * The modal is rendered through the shared, already-centred
   * {@link createGameOverOverlay}: a full-viewport input-blocking backdrop, a
   * box centred on the 1280×720 viewport, the result title (win/lose), the
   * end-state copy ({@link risingEndStateCopy}) with the final VP totals, and
   * the `[ Play Again ]` / `[ Menu ]` actions. Its objects are mounted under a
   * single HUD-parented container — the {@link gameOverOverlay} observability
   * surface — so the whole dialog shares the HUD z-ordering, renders above the
   * board, and is dismissed as one unit.
   *
   * `[ Play Again ]` starts a fresh match in every mode, including from a
   * replay-mode end-of-match modal (producer decision, 2026-10-26); `[ Menu ]`
   * returns to the Game Selector. Presentation only: the title reads the
   * **composed match outcome** ({@link risingEndStateTitle}), so a
   * timeline-control win is titled a victory even when the VP totals are
   * level, and the copy and VP totals remain sourced from
   * {@link risingEndStateCopy} and the settled state.
   *
   * Fired by the turn controller's game-end finalisation, after the
   * end-of-round autosave, so a finished game is never re-saved after being
   * cleared. Skipped in replay mode, which must neither load nor clear the
   * player's checkpoint.
   */
  private handleGameOver(state: RisingState): void {
    this.dismissGameOverOverlay();
    const title = risingEndStateTitle(state);
    const won = title === 'Victory';

    const root = this.add.container(0, 0).setDepth(2000);
    const overlay = createGameOverOverlay(this, {
      title,
      titleColor: won ? '#88ff88' : '#ff8888',
      summaryText: `${risingEndStateCopy(state)}\n\nPlayer ${state.playerVp} VP — Adversary ${state.adversaryVp} VP`,
      onPlayAgain: () => this.startSession(this.createFreshState()),
      onMenu: () => this.scene.start('GameSelectorScene'),
      // Keep the game's dark backdrop tone; the shared component owns the
      // centring, title, summary and action layout.
      background: { depth: 10, color: 0x0a0d14, alpha: 0.78 },
      box: { width: 540, height: 420, color: 0x0a0d14, alpha: 0.9 },
    });

    // Mount the shared overlay's objects under this one HUD-parented root.
    // The actions are added last, so they stay above the input-blocking
    // backdrop (and above the HUD controls created earlier).
    this.hudContainer.add(root);
    for (const object of overlay.objects) {
      root.add(object);
    }

    this.gameOverOverlay = root;
    this.gameOverOverlay.setVisible(true);
    this.clearFinishedCheckpoint();
  }

  /**
   * Open the player-initiated `Initiate Face-Off?` confirmation dialog and
   * resolve `true` for `Yes`, `false` for `No` (RISE-0MXUB0TD90093OOV).
   *
   * A compact, scrim-free surface (RISE-0MY6R2TXW000ALCD): one HUD-parented
   * container ({@link faceOffDialogRoot}) holding a small opaque box, the title
   * and the two actions, anchored in the lower band below the staged support
   * fan so the staged cards at the contested slot stay visible while the
   * player answers. The box itself stays interactive so pointer input inside
   * it never leaks to the board, and the controller's resolution gate refuses
   * conflicting game input while the promise is pending. The dialog owns no
   * rules state: the controller stages the preview and awaits this promise.
   */
  private showFaceOffConfirmation(
    _request: FaceOffConfirmationRequest,
  ): Promise<boolean> {
    this.dismissFaceOffDialog();
    return new Promise<boolean>((resolve) => {
      const root = this.add.container(0, 0).setDepth(RISING_FACE_OFF_DIALOG_DEPTH);
      this.hudContainer.add(root);
      let settled = false;
      const settle = (accepted: boolean): void => {
        if (settled) return;
        settled = true;
        this.dismissFaceOffDialog();
        resolve(accepted);
      };

      const boxWidth = RISING_FACE_OFF_DIALOG_WIDTH;
      const boxHeight = RISING_FACE_OFF_DIALOG_HEIGHT;
      const centreX = GAME_W / 2;
      const boxBottom = GAME_H - RISING_FACE_OFF_DIALOG_BOTTOM_MARGIN;
      const boxTop = boxBottom - boxHeight;

      const box = this.add
        .rectangle(
          centreX,
          boxTop + boxHeight / 2,
          boxWidth,
          boxHeight,
          RISING_FACE_OFF_DIALOG_FILL,
          1,
        )
        .setStrokeStyle(2, RISING_FACE_OFF_DIALOG_BORDER, 1)
        .setInteractive()
        .setName('face-off-confirmation-box');
      const title = this.add
        .text(
          centreX,
          boxTop + RISING_FACE_OFF_DIALOG_TITLE_INSET,
          'Initiate Face-Off?',
          {
            fontSize: '22px',
            color: '#f0c040',
            fontFamily: FONT_FAMILY,
            fontStyle: 'bold',
          },
        )
        .setOrigin(0.5, 0.5)
        .setName('face-off-confirmation-title');

      const actionStyle = {
        fontSize: '22px',
        color: '#e8e2d0',
        fontFamily: FONT_FAMILY,
      };
      const actionY = boxBottom - RISING_FACE_OFF_DIALOG_ACTION_INSET;
      const yes = this.add
        .text(
          centreX - RISING_FACE_OFF_DIALOG_ACTION_HALF_SPACING,
          actionY,
          '[ Yes ]',
          actionStyle,
        )
        .setOrigin(0.5, 0.5)
        .setName('face-off-confirmation-yes');
      const no = this.add
        .text(
          centreX + RISING_FACE_OFF_DIALOG_ACTION_HALF_SPACING,
          actionY,
          '[ No ]',
          actionStyle,
        )
        .setOrigin(0.5, 0.5)
        .setName('face-off-confirmation-no');
      yes.setInteractive({ useHandCursor: true });
      // Settle on the release, not the press: destroying the dialog on the
      // press would let the matching release land on whatever card or slot sits
      // beneath the compact surface.
      yes.on('pointerup', () => settle(true));
      no.setInteractive({ useHandCursor: true });
      no.on('pointerup', () => settle(false));
      root.add([box, title, yes, no]);
      this.faceOffDialogRoot = root;
      this.boardRenderer?.setFaceOffConfirmationOpen(true);

      // Scene-level fallback: a pointer aimed at either action settles the
      // dialog even if another interactive object wins the input sort. The hit
      // test is against the action texts' world bounds, so either pointer
      // arrives once.
      const onPointerUp = (pointer: Phaser.Input.Pointer): void => {
        const x = pointer?.x;
        const y = pointer?.y;
        if (typeof x !== 'number' || typeof y !== 'number') return;
        const within = (action: Phaser.GameObjects.Text): boolean => {
          const bounds = action.getBounds();
          return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
        };
        if (within(yes)) {
          settle(true);
        } else if (within(no)) {
          settle(false);
        }
      };
      this.faceOffDialogPointerHandler = onPointerUp;
      this.input.on('pointerup', onPointerUp);
    });
  }

  /**
   * Destroy the `Initiate Face-Off?` confirmation dialog, if open (a choice,
   * a new session or scene shutdown).
   */
  private dismissFaceOffDialog(): void {
    const root = this.faceOffDialogRoot;
    const pointerHandler = this.faceOffDialogPointerHandler;
    this.faceOffDialogRoot = null;
    this.faceOffDialogPointerHandler = null;
    if (pointerHandler) {
      try {
        this.input?.off('pointerup', pointerHandler);
      } catch {
        // The scene may already be tearing down.
      }
    }
    if (root) {
      this.boardRenderer?.setFaceOffConfirmationOpen?.(false);
      try {
        root.destroy();
      } catch {
        // The container may already be destroyed with the scene.
      }
    }
  }

  /**
   * Destroy the game-over modal, if any (a new session or shutdown).
   *
   * The modal is a single container holding every object the shared overlay
   * created, so destroying it removes the backdrop, box, copy and actions
   * together (`Container.exclusive` destroys its children).
   */
  private dismissGameOverOverlay(): void {
    if (!this.gameOverOverlay) return;
    this.gameOverOverlay.destroy();
    this.gameOverOverlay = null;
  }

  /**
   * Autosave the settled session after every state-changing card action (AC1).
   *
   * Fired by the turn controller's `onStateSettled` for the player's spirit
   * placement, the adversary's card play, the player's counter and decline,
   * plus undo/redo — so the single `turn-start` run slot
   * (`THERISING_RUN_SLOT`) always reflects the latest settled state. The
   * end-of-round checkpoint is therefore persisted **on settle** (immediate,
   * Q2A/AC3) — never on the delayed, gated `onRoundCompleted` — so a quit
   * during the ~3-4s resolution window never loses the resolved state.
   * Fire-and-forget, so a failed or unavailable save never blocks play;
   * skipped in replay mode.
   */
  private autosaveSettledSession(): void {
    if (this.replayMode) return;
    // A session-boundary auto-draw (RISE-0MXN5P9N400284LC) is not a settled
    // player action: saving it would overwrite the checkpoint the resume check
    // is about to read (and seed a fresh game with one the overlay offers to
    // "resume"). Swallow its commit settle and its presentation-completion
    // settle; once both are counted the next settle autosaves normally again.
    if (this.sessionBoundaryAutoDrawSettleCount >= 0) {
      this.sessionBoundaryAutoDrawSettleCount += 1;
      if (this.sessionBoundaryAutoDrawSettleCount >= 2) {
        this.sessionBoundaryAutoDrawSettleCount = -1;
      }
      return;
    }
    requestRisingAutosave(this.saveStore, this.risingState);
  }

  /**
   * Clear the finished session's checkpoint when the match ends (AC4).
   *
   * Hooked to the turn controller's game-end finalisation, which fires after
   * the end-of-round autosave, so a finished game is never re-saved after
   * being cleared (AC2). Fire-and-forget and best-effort, so a failed clear
   * never blocks the game-end animation; skipped in replay mode, which must
   * neither load nor clear the player's checkpoint (AC4).
   */
  private clearFinishedCheckpoint(): void {
    if (this.replayMode) return;
    requestRisingClear(this.saveStore);
  }

  /**
   * Open the right-click menu for an event-time request.
   *
   * The game's model-shaped request is retained here — it is what a chosen entry
   * resolves against ({@link handleContextMenuAction}) — and translated into the
   * engine's content request, so the engine paints exactly the detail lines and
   * ordered actions the model produced, at the pointer it was built from.
   *
   * @param request The request the card pointer wiring built at event time.
   */
  private showContextMenu(request: ContextMenuRequest): void {
    const controller = this.contextMenuView;
    if (!controller) return;
    this.pendingContextMenuRequest = request;
    controller.show(toContextMenuViewRequest(request));
  }

  /**
   * Forward a chosen menu entry to the turn controller's dispatch seam.
   *
   * The engine hands back the descriptor the model supplied (a stable id plus
   * copy); the game resolves it against the request the menu was opened for, so
   * a hand index or board slot that shifted since paint time still resolves to
   * the entity the player pressed. The retained request is dropped here, so a
   * second choice can never dispatch against a closed menu.
   *
   * @param action The descriptor the engine reported as chosen.
   */
  private handleContextMenuAction(action: EngineContextMenuAction): void {
    const request = this.pendingContextMenuRequest;
    this.pendingContextMenuRequest = null;
    if (!request) return;
    const command = resolveContextMenuAction(request, action);
    if (command) this.dispatchContextMenuCommand(command);
  }

  /**
   * Forward a resolved right-click-menu action to the turn controller's
   * dispatch seam (parent AC3).
   *
   * The controller's four thin wrappers call the same legality seams the
   * click/drag gestures use, so a menu action applies exactly the same
   * transition, undo step, transcript entry, animation and settle — and a
   * refusal surfaces the same rules reason as a toast, with no state change.
   * Routing lives here (not in the DOM view) so the view never touches game
   * state and every menu action has one dispatch choke point
   * (RISE-0MWO84GB3005W79O).
   */
  private dispatchContextMenuCommand(command: ContextMenuDispatchCommand): void {
    const controller = this.turnController;
    if (!controller) return;
    switch (command.kind) {
      case 'hand-play':
        controller.dispatchHandPlay(command.handIndex, command.slotIndex);
        break;
      case 'hand-discard':
        controller.dispatchHandDiscard(command.handIndex);
        break;
      case 'stack-move':
        controller.dispatchStackMove(command.side, command.slotIndex, command.direction);
        break;
      case 'stack-retire':
        controller.dispatchStackRetire(command.side, command.slotIndex);
        break;
    }
  }

  private resolveReducedMotion(): boolean {
    try {
      if (this.replayMode) return true;
      return getReducedMotion();
    } catch {
      return false;
    }
  }

  /**
   * Sync the undo/redo button enabled state with the placement history and
   * the resolution gate (AC4/Q1A).
   *
   * While the gated end-of-round sequence plays the buttons show disabled
   * regardless of history; the release beat (`onRoundCompleted`) re-enables
   * them. Safe to call before {@link initUndoRedoButtons} (does nothing).
   */
  private refreshUndoRedoButtonState(): void {
    if (!this.turnController) return;
    try {
      const gated = this.turnController.isResolutionSequencePlaying;
      this.refreshUndoRedoButtons(
        !gated && this.turnController.undoRedo.canUndo(),
        !gated && this.turnController.undoRedo.canRedo(),
      );
    } catch {
      // Ignore — buttons may not exist in replay mode.
    }
  }

  /**
   * Sync the HUD End turn button's enabled state with the controller gate
   * (RISE-0MXN5P81T0097O33 AC3).
   *
   * Enabled exactly when the turn-draw flag is on and the controller reports
   * the player's turn idle with no action or presentation in flight. Safe to
   * call before the button or controller exists (does nothing).
   */
  private refreshEndTurnButtonState(): void {
    if (!this.boardRenderer || !this.turnController) return;
    try {
      this.boardRenderer.setEndTurnEnabled(
        getTurnDraw() && this.turnController.isEndTurnEnabled,
      );
    } catch {
      // Ignore — the button may not exist (replay mode / flag off).
    }
  }
}
