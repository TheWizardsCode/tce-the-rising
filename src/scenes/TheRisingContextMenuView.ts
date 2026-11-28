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
import type { ContextMenuAction } from '../TheRisingContextMenu';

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

  private readonly handleKeyDown = (event: Event): void => {
    if (!this.open) return;
    const key = (event as KeyboardEvent).key;
    if (key === 'Escape' || key === 'Esc') this.dismiss();
  };

  private readonly handleWindowBlur = (): void => {
    this.dismiss();
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.doc?.hidden) this.dismiss();
  };

  constructor(options: ContextMenuViewOptions) {
    this.onAction = options.onAction;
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

  /** Close the menu, then hand the chosen action to the caller. */
  private choose(action: ContextMenuAction): void {
    this.dismiss();
    this.onAction(action.id, action);
  }
}
