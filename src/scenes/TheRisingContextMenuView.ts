/**
 * 1916: The Rising — context-menu DOM view
 * (RISE-0MWO84E2B006V9FR, parent RISE-0MWNEC7QC003KN5W).
 *
 * The right-click menu's **model** (`TheRisingContextMenu`) is renderer-free
 * data: the card's detail lines and the ordered list of actions the rules
 * allow. This module is the **view** — the DOM overlay that paints that model
 * at the pointer, routes an action choice back to the caller by its stable id
 * (together with the chosen descriptor, so a dispatcher can route by
 * `kind`/`slotIndex` without parsing the id), and dismisses itself on every
 * path the menu must close on.
 *
 * The view deliberately mirrors the engine's DOM tooltip
 * ({@link TooltipManager}) so the menu and the tooltip read as one visual
 * language:
 *
 * - it is a `position: fixed` node appended to the document body, so it can
 *   never extend the page's scrollable area;
 * - it flips above/left of the pointer and is finally clamped with the shared
 *   {@link computeViewportTooltipPosition} helper, so it is **always fully
 *   inside the viewport** (the tooltip's clamp approach, not a second one);
 * - it paints instantly — there is no animation dependency, so reduced motion
 *   needs no special case.
 *
 * **Dismissal is the view's job; state is never touched.** Escape, a click
 * (left or right) outside the overlay, window blur and a hidden document all
 * hide it without invoking the action callback. A board repaint or the
 * target card leaving play is not something the DOM can observe, so the scene
 * calls {@link ContextMenuView.dismiss} on those paths — again without an
 * action. A right-click on another card is the caller's next `show()`, which
 * repaints the same overlay for the new target.
 *
 * **The overlay consumes its own press/release.** Phaser listens for mouse
 * input on the **window**, not only the canvas (`input.windowEvents` defaults
 * to `true`), and its `MouseManager` deliberately processes events whose
 * `target` is not the canvas — exactly a body-level overlay sitting above it.
 * Without consuming them, a press on a menu entry is hit-tested against the
 * game world at the pointer's coordinates, so the card behind the menu is
 * selected; that pass-through click also repaints the board, which dismisses
 * the menu before the entry's own `click` runs and the chosen action is lost
 * (RISE-0MX4IYV2L0004ZHG). The root therefore default-prevents and stops
 * `mousedown`/`mouseup` that land inside it, before they reach the window
 * (see {@link ContextMenuView.handleOverlayPress}).
 *
 * @module src/scenes/TheRisingContextMenuView
 */

// The engine's tooltip placement helpers are imported from their precise
// module (`@ui/Tooltip`) rather than the `@ui` barrel: the barrel re-exports
// Phaser-coupled modules that cannot be evaluated in a Node unit environment,
// whereas `Tooltip.ts` loads cleanly (the shared manager's own unit spec is
// the precedent). `Tooltip.ts` itself imports Phaser, but Phaser's entry is
// safe to evaluate headlessly; only the barrel's other members are not.
import { computeViewportTooltipPosition, TOOLTIP_BOUNDS_MARGIN } from '@ui/Tooltip';
import { FONT_FAMILY } from '@ui/constants';
import {
  resolveContextMenuAction,
  type ContextMenuAction,
  type ContextMenuDispatchCommand,
  type ContextMenuRequest,
} from '../TheRisingContextMenu';

/**
 * The model surface the view paints.
 *
 * Both menu models ({@link HandCardMenuModel} and {@link BoardStackMenuModel})
 * structurally satisfy it, so the caller hands over the model unchanged.
 */
export interface ContextMenuViewContent {
  /** The logical detail lines, exactly the tooltip composition. */
  readonly detailLines: readonly string[];
  /** The legal actions, in reading order. */
  readonly actions: readonly ContextMenuAction[];
}

/**
 * Called with the chosen action's stable id (e.g. `play-slot-0`, `discard`) and
 * its full descriptor.
 *
 * The id is the stable handle the sibling controller dispatch used before the
 * descriptor was threaded through; the descriptor is handed over as well so the
 * caller routes a menu action by its typed `kind` and `slotIndex` rather than
 * parsing the id string (RISE-0MWO84FJP0019WPR).
 */
export type ContextMenuActionHandler = (
  actionId: string,
  action: ContextMenuAction,
) => void;

/** Construction options for {@link ContextMenuView}. */
export interface ContextMenuViewOptions {
  /** Invoked with the stable id of the action the player chose. */
  readonly onAction: ContextMenuActionHandler;
  /**
   * Invoked on **every** dismissal, whichever path closed the menu.
   *
   * The scene uses it to clear the active-tooltip bookkeeping when the menu
   * closes (RISE-0MWO84GB3005W79O AC5): the menu superseded the tooltip on the
   * pressed card, so closing it must leave no pending dwell behind that could
   * later surface a stale overlay. Not invoked by {@link ContextMenuView.destroy}
   * — scene teardown already hides the tooltip with the rest of the session.
   */
  readonly onDismiss?: () => void;
  /**
   * The document the overlay lives in (defaults to `globalThis.document`).
   *
   * Injectable so the view can be unit-tested in a bare Node environment and
   * embedded in a non-browser host; production callers leave it unset.
   */
  readonly document?: Document | null;
  /**
   * The window the overlay clamps against (defaults to `globalThis.window`).
   *
   * Injectable for the same reason as {@link ContextMenuViewOptions.document}.
   */
  readonly window?: Window | null;
}

/** Options for {@link computeContextMenuPosition}. */
export interface ContextMenuPositionOptions {
  /** Pointer X in viewport (client / screen) coordinates. */
  readonly screenX: number;
  /** Pointer Y in viewport (client / screen) coordinates. */
  readonly screenY: number;
  /** The measured menu width in pixels. */
  readonly menuWidth: number;
  /** The measured menu height in pixels. */
  readonly menuHeight: number;
  /** Visible viewport width in pixels. */
  readonly viewportWidth: number;
  /** Visible viewport height in pixels. */
  readonly viewportHeight: number;
  /** Gap kept clear of every edge (defaults to the tooltip's 4 px). */
  readonly margin?: number;
}

/**
 * Place the menu at the pointer, flipping and clamping it into the viewport.
 *
 * Delegates to the shared {@link computeViewportTooltipPosition} with a zero
 * offset (the menu opens **at** the cursor, unlike a hover tooltip's 10 px
 * gap), so the menu and the tooltip can never disagree about what "inside the
 * viewport" means. Pure and exported so the four-edge placement is unit-tested
 * without a DOM.
 *
 * @param options The pointer, the measured menu size and the viewport.
 * @returns The clamped top-left corner the menu must be positioned at.
 */
export function computeContextMenuPosition(
  options: ContextMenuPositionOptions,
): { readonly x: number; readonly y: number } {
  return computeViewportTooltipPosition({
    screenX: options.screenX,
    screenY: options.screenY,
    tooltipWidth: options.menuWidth,
    tooltipHeight: options.menuHeight,
    viewportWidth: options.viewportWidth,
    viewportHeight: options.viewportHeight,
    offsetX: 0,
    offsetY: 0,
    margin: options.margin ?? TOOLTIP_BOUNDS_MARGIN,
  });
}

/** A numeric pixel reading coerced to `0` when the DOM offers none. */
function pixels(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * The DOM overlay that paints a context-menu model at the pointer.
 *
 * One instance is owned by the scene for its lifetime (created alongside the
 * tooltip, destroyed in `shutdown`). It keeps a single hidden root node and a
 * single set of global listeners; {@link show} repaints the root's children and
 * {@link destroy} removes the node and every listener it registered.
 */
export class ContextMenuView {
  private readonly onAction: ContextMenuActionHandler;
  private readonly onDismiss?: () => void;
  private readonly doc: Document | null;
  private readonly win: Window | null;
  private readonly root: HTMLElement | null;
  private readonly detailNode: HTMLElement | null;
  private readonly actionsNode: HTMLElement | null;
  private actionNodes: HTMLButtonElement[] = [];
  private open = false;
  private destroyed = false;

  private readonly handlePointerDown = (event: Event): void => {
    // Any button (left or right) that lands outside the overlay dismisses it.
    if (!this.open) return;
    const target = event.target as Node | null;
    if (this.root && target && this.root.contains(target)) return;
    this.dismiss();
  };

  /**
   * Consume a mouse press/release that lands inside the overlay.
   *
   * Phaser's `MouseManager` installs **window-level** `mousedown`/`mouseup`
   * handlers (`input.windowEvents` defaults to `true`) that process events whose
   * `target` is not the canvas, and it skips them only when
   * `event.defaultPrevented` is already set. The menu is a body-level overlay
   * above the canvas, so an unconsumed press is hit-tested against the game
   * world at the pointer's coordinates and lands on the card behind the menu —
   * selecting it, and (because that pass-through click completes synchronously)
   * repainting the board, which dismisses the menu before the entry's own
   * `click` runs and silently loses the chosen action (RISE-0MX4IYV2L0004ZHG).
   *
   * The listener sits on the root in the **bubble** phase, so it runs after the
   * entry's own handlers but before the event reaches `document`/`window`:
   * `preventDefault()` is what Phaser's window handlers check, and
   * `stopPropagation()` keeps the press out of every other window-level input
   * listener. The `click` the browser derives afterwards is left alone, so the
   * chosen entry still dispatches exactly once.
   */
  private readonly handleOverlayPress = (event: Event): void => {
    if (!this.open) return;
    const target = event.target as Node | null;
    if (!this.root || !target || !this.root.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly handleKeyDown = (event: Event): void => {    if (!this.open) return;
    const keyboardEvent = event as KeyboardEvent & { stopPropagation?: () => void };
    const key = keyboardEvent.key;
    if (key === 'Escape' || key === 'Esc') {
      // The open menu owns Escape: consume it so a global Escape toggle (the
      // engine's Settings panel defaults to Escape) cannot open on top of the
      // dismissal the player asked for. The view listens on `document`, ahead
      // of the engine's window-level keyboard manager, so stopping propagation
      // here keeps that manager from seeing this press.
      keyboardEvent.stopPropagation?.();
      this.dismiss();
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.dismiss();
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.doc?.hidden) this.dismiss();
  };

  constructor(options: ContextMenuViewOptions) {
    this.onAction = options.onAction;
    this.onDismiss = options.onDismiss;
    this.doc = options.document ?? (globalThis as { document?: Document }).document ?? null;
    this.win = options.window ?? (globalThis as { window?: Window }).window ?? null;

    if (!this.doc) {
      this.root = null;
      this.detailNode = null;
      this.actionsNode = null;
      return;
    }

    const root = this.doc.createElement('div');
    root.setAttribute('role', 'menu');
    root.setAttribute('aria-label', 'Card actions');
    root.style.position = 'fixed';
    root.style.background = 'rgba(0,0,0,0.92)';
    root.style.color = '#ffffff';
    root.style.padding = '6px 8px';
    root.style.borderRadius = '6px';
    root.style.fontFamily = FONT_FAMILY;
    root.style.fontSize = '12px';
    root.style.zIndex = '2147483647';
    root.style.maxWidth = '320px';
    root.style.boxShadow = '0 4px 16px rgba(0,0,0,0.5)';
    root.style.display = 'none';

    const detailNode = this.doc.createElement('div');
    detailNode.style.whiteSpace = 'pre-wrap';
    detailNode.style.marginBottom = '4px';

    const actionsNode = this.doc.createElement('div');
    actionsNode.style.display = 'flex';
    actionsNode.style.flexDirection = 'column';
    actionsNode.style.gap = '2px';

    root.appendChild(detailNode);
    root.appendChild(actionsNode);
    this.doc.body.appendChild(root);

    this.root = root;
    this.detailNode = detailNode;
    this.actionsNode = actionsNode;

    this.doc.addEventListener('pointerdown', this.handlePointerDown, true);
    this.doc.addEventListener('keydown', this.handleKeyDown);
    this.doc.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.win?.addEventListener('blur', this.handleWindowBlur);
    // Bubble-phase on the overlay root: runs before the event reaches the
    // window, where Phaser's game input listeners live (RISE-0MX4IYV2L0004ZHG).
    root.addEventListener('mousedown', this.handleOverlayPress);
    root.addEventListener('mouseup', this.handleOverlayPress);
  }

  /** Whether the overlay is currently painted. */
  get isOpen(): boolean {
    return this.open;
  }

  /**
   * Paint `content` at the pointer and show it immediately.
   *
   * The overlay is measured and clamped into the viewport synchronously (no
   * animation, no timer), so it is fully visible on the next paint. Calling
   * `show` while open simply repaints the same node for the new content — the
   * right-click-on-another-card path.
   *
   * @param content The menu model to paint.
   * @param screenX The pointer X in viewport (client) coordinates.
   * @param screenY The pointer Y in viewport (client) coordinates.
   */
  show(content: ContextMenuViewContent, screenX: number, screenY: number): void {
    if (this.destroyed || !this.root || !this.detailNode || !this.actionsNode) return;

    this.detailNode.textContent = content.detailLines.join('\n');
    this.replaceActions(content.actions);

    // Display first: the clamp below measures the rendered size.
    this.root.style.display = 'block';

    const width = pixels(this.root.offsetWidth);
    const height = pixels(this.root.offsetHeight);
    const viewportWidth = pixels(this.win?.innerWidth);
    const viewportHeight = pixels(this.win?.innerHeight);

    let left = screenX;
    let top = screenY;
    if (viewportWidth > 0 && viewportHeight > 0) {
      const position = computeContextMenuPosition({
        screenX,
        screenY,
        menuWidth: width,
        menuHeight: height,
        viewportWidth,
        viewportHeight,
      });
      left = position.x;
      top = position.y;
    }

    this.root.style.left = `${Math.round(left)}px`;
    this.root.style.top = `${Math.round(top)}px`;
    this.open = true;
  }

  /**
   * Hide the overlay without invoking the action callback.
   *
   * This is the single dismissal path for Escape, outside clicks, window
   * blur/hidden **and** the state events the DOM cannot observe — a board
   * repaint, the target card leaving play, or a presentation guard starting.
   * It never changes game state: the caller owns that transition.
   */
  dismiss(): void {
    if (!this.open) return;
    this.open = false;
    if (this.root) this.root.style.display = 'none';
    // One dismissal hook for every close path, so the caller can clear the
    // tooltip bookkeeping that `show()` superseded (RISE-0MWO84GB3005W79O AC5).
    this.onDismiss?.();
  }

  /**
   * Remove the overlay and every listener it registered.
   *
   * Called from the scene's teardown, so no node or handler survives a scene
   * switch, replay restart or `Resume` rebuild. Idempotent.
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.open = false;

    if (this.doc) {
      this.doc.removeEventListener('pointerdown', this.handlePointerDown, true);
      this.doc.removeEventListener('keydown', this.handleKeyDown);
      this.doc.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.win?.removeEventListener('blur', this.handleWindowBlur);

    if (this.root) {
      this.root.removeEventListener('mousedown', this.handleOverlayPress);
      this.root.removeEventListener('mouseup', this.handleOverlayPress);
    }

    for (const node of this.actionNodes) node.remove();
    this.actionNodes = [];

    if (this.root) {
      this.root.remove();
    }
  }

  /** Rebuild the action entry buttons, in model order. */
  private replaceActions(actions: readonly ContextMenuAction[]): void {
    if (!this.doc || !this.actionsNode) return;
    for (const node of this.actionNodes) node.remove();
    this.actionNodes = [];

    for (const action of actions) {
      const button = this.doc.createElement('button') as HTMLButtonElement;
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.tabIndex = 0;
      button.textContent = action.label;
      button.disabled = !action.enabled;
      button.style.fontFamily = FONT_FAMILY;
      button.style.fontSize = '12px';
      button.style.color = '#ffffff';
      button.style.background = 'rgba(255,255,255,0.08)';
      button.style.border = '1px solid rgba(255,255,255,0.2)';
      button.style.borderRadius = '4px';
      button.style.padding = '4px 8px';
      button.style.textAlign = 'left';
      button.style.cursor = 'pointer';

      // A mouse click chooses the action. Enter/Space are handled explicitly
      // (and default-prevented) so a focused entry is keyboard-operable
      // without the browser synthesising a second click.
      button.addEventListener('click', (event: Event) => {
        event.preventDefault();
        this.choose(action);
      });
      button.addEventListener('keydown', (event: Event) => {
        const key = (event as KeyboardEvent).key;
        if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
        event.preventDefault();
        this.choose(action);
      });

      this.actionsNode.appendChild(button);
      this.actionNodes.push(button);
    }
  }

  /**
   * Hand the chosen action to the caller, then close the menu.
   *
   * The action callback runs **before** the dismissal hook on purpose: the
   * callback dispatches against the request that produced this menu (and may
   * itself repaint, which dismisses the menu). Dismissing afterwards is
   * idempotent and covers a refused action that repainted nothing.
   */
  private choose(action: ContextMenuAction): void {
    this.onAction(action.id, action);
    this.dismiss();
  }
}

/**
 * Register the scoped native-context-menu suppression for the game canvas.
 *
 * The browser's `contextmenu` default action is cancelled **on the canvas
 * element only** (RISE-0MWO84GB3005W79O AC2): the listener is never installed
 * on the document or the window, so right-clicking anywhere else on the page
 * keeps the browser's own menu. Cancelling during the canvas element's phase is
 * enough to stop the native menu — the default action is decided by the
 * cancelable flag, not by where the bubble ends.
 *
 * @param canvas The game canvas, or `null`/`undefined` in a headless host.
 * @returns An idempotent disposer that removes exactly this listener — call it
 *   on scene teardown so no handler survives a scene switch (AC3).
 */
export function suppressCanvasContextMenu(
  canvas: EventTarget | null | undefined,
): () => void {
  const target = canvas as {
    addEventListener?: (type: string, handler: (event: Event) => void) => void;
    removeEventListener?: (type: string, handler: (event: Event) => void) => void;
  } | null | undefined;
  if (!target || typeof target.addEventListener !== 'function') return () => {};

  const handler = (event: Event): void => {
    event.preventDefault();
  };
  target.addEventListener('contextmenu', handler);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    target.removeEventListener?.('contextmenu', handler);
  };
}

/** Construction options for {@link ContextMenuSceneController}. */
export interface ContextMenuSceneControllerOptions {
  /**
   * Hide the shared tooltip and clear its bookkeeping for the pressed card.
   *
   * The scene supplies `TheRisingRenderer.dismissCardTooltip`, so the menu never
   * reintroduces a second tooltip mechanism: opening the menu supersedes the
   * hover overlay, and closing it leaves no pending dwell behind
   * (RISE-0MWO84GB3005W79O AC4/AC5).
   */
  readonly dismissTooltip: () => void;
  /**
   * Forward a resolved action to the turn controller's dispatch seam.
   *
   * The scene owns the controller, so it supplies the four thin dispatch
   * wrappers; this module only resolves the descriptor into a command.
   */
  readonly dispatch: (command: ContextMenuDispatchCommand) => void;
  /** Injectable document for headless unit tests (see {@link ContextMenuView}). */
  readonly document?: Document | null;
  /** Injectable window for headless unit tests (see {@link ContextMenuView}). */
  readonly window?: Window | null;
}

/**
 * The scene-lifecycle owner of the right-click menu.
 *
 * This is the seam between the DOM view and `TheRisingScene`: it creates the
 * view, installs the canvas-scoped native-menu suppression, remembers the
 * **event-time** menu request so a chosen action targets the card that was
 * actually pressed, and tears everything down on scene shutdown
 * (RISE-0MWO84GB3005W79O). Keeping it renderer-free (it only touches the DOM
 * and two injected callbacks) makes the whole lifecycle unit-testable without
 * a Phaser scene.
 *
 * The {@link dismiss} method is also the **repaint** seam: the renderer calls it
 * from `refreshAll`, so a board repaint always closes an open menu (AC6).
 */
export class ContextMenuSceneController {
  /** The DOM overlay this controller owns. */
  readonly view: ContextMenuView;
  private readonly dismissTooltip: () => void;
  private readonly dispatch: (command: ContextMenuDispatchCommand) => void;
  /** The request the open menu was built from — cleared on every close. */
  private request: ContextMenuRequest | null = null;
  private releaseCanvas: (() => void) | null = null;

  constructor(options: ContextMenuSceneControllerOptions) {
    this.dismissTooltip = options.dismissTooltip;
    this.dispatch = options.dispatch;
    this.view = new ContextMenuView({
      onAction: (_actionId, action) => this.choose(action),
      onDismiss: () => this.handleDismissed(),
      document: options.document,
      window: options.window,
    });
  }

  /** Whether the menu is currently painted. */
  get isOpen(): boolean {
    return this.view.isOpen;
  }

  /**
   * Suppress the native context menu on the game canvas (AC2).
   *
   * Re-attaching releases the previous listener first, so a repeated `create()`
   * can never stack handlers; a headless host without a canvas is a no-op.
   */
  attach(canvas: EventTarget | null | undefined): void {
    this.releaseCanvas?.();
    this.releaseCanvas = suppressCanvasContextMenu(canvas);
  }

  /**
   * Open (or repaint) the menu for an event-time request.
   *
   * The tooltip is dismissed **first and synchronously**, so the menu opens
   * immediately and supersedes any visible tooltip for the pressed card rather
   * than waiting out the hover dwell (AC4).
   */
  show(request: ContextMenuRequest): void {
    this.dismissTooltip();
    this.request = request;
    this.view.show(request.model, request.screenX, request.screenY);
  }

  /**
   * Close the menu without an action (repaint, stale target, Escape, outside
   * click, blur/hidden). The request is dropped with the menu, so a stale
   * action can never dispatch afterwards (AC6).
   */
  dismiss(): void {
    this.request = null;
    this.view.dismiss();
  }

  /**
   * Resolve a chosen descriptor against the event-time request and dispatch it.
   *
   * Public so the unit spec can exercise the routing directly; production
   * callers reach it through the view's action callback. A descriptor that does
   * not belong to the open request's menu kind is a no-op.
   */
  choose(action: ContextMenuAction): void {
    const request = this.request;
    if (!request) return;
    const command = resolveContextMenuAction(request, action);
    // Close before dispatching: the action is resolved against the event-time
    // request, and the menu must never outlive the choice (a dispatch may also
    // repaint, which dismisses again — idempotently).
    this.dismiss();
    if (command) this.dispatch(command);
  }

  /** Remove the canvas listener and the overlay (scene shutdown, AC1/AC3). */
  destroy(): void {
    this.request = null;
    this.releaseCanvas?.();
    this.releaseCanvas = null;
    this.view.destroy();
  }

  /** Every view dismissal clears the request and the superseded tooltip. */
  private handleDismissed(): void {
    this.request = null;
    this.dismissTooltip();
  }
}
