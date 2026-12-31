/**
 * 1916: The Rising — context-menu press consumption
 * (RISE-0MX231P5D002GSYL, guarding the shipped fix RISE-0MX4IYV2L0004ZHG).
 *
 * The engine owns the right-click overlay (`@ui/ContextMenu`), but its published
 * release does not yet consume the press/release that lands on its own entries.
 * Phaser listens for mouse input on the **window**, not only the canvas
 * (`input.windowEvents` defaults to `true`), and its `MouseManager` deliberately
 * processes events whose `target` is not the canvas — exactly a body-level
 * overlay sitting above it. Unconsumed, a press on a menu entry is hit-tested
 * against the game world at the pointer's coordinates: the card behind the menu
 * is selected, that pass-through click repaints the board, the repaint dismisses
 * the menu, and the entry's own `click` never gets to dispatch.
 *
 * So the *host* keeps one small piece of wiring the engine has not absorbed yet
 * (`CG-0MXGTEAXF006334J`): a capture-phase `mousedown`/`mouseup` guard on the
 * document that, **only while a menu is open**, default-prevents and
 * stop-propagates a press that lands inside a `[role="menu"]` overlay.
 *
 * - `preventDefault()` is what Phaser's window handlers check, so the game's
 *   input layer never sees the press;
 * - `stopPropagation()` keeps it out of every other window-level listener;
 * - capture phase means the guard runs *before* those window listeners;
 * - a press **outside** the menu is untouched, so the engine's own
 *   outside-press dismissal still closes the menu as designed;
 * - the `click` the browser derives afterwards is left alone, so the chosen
 *   entry still dispatches exactly once.
 *
 * This is deliberately generic DOM wiring, not game content: it is deleted the
 * moment the engine component consumes the press itself.
 */

/** Options for {@link installContextMenuPressGuard}. */
export interface ContextMenuPressGuardOptions {
  /**
   * Whether a context menu is currently painted.
   *
   * Read per event, so the guard is inert whenever no menu is open and needs no
   * install/uninstall cycle per open.
   */
  isOpen: () => boolean;
  /**
   * The document to listen on (defaults to `globalThis.document`).
   *
   * Injectable so the guard is unit-testable in a bare Node environment;
   * production callers leave it unset.
   */
  document?: Document | null;
}

/** The selector a menu overlay's root carries (the engine sets `role="menu"`). */
const MENU_SELECTOR = '[role="menu"]';

/**
 * Install the interim overlay press guard for the lifetime of a scene.
 *
 * @param options The open-state probe and an injectable document.
 * @returns An idempotent disposer that removes exactly the two listeners this
 *   call registered — call it on scene shutdown so no handler survives a scene
 *   switch. A host without a document is a no-op.
 */
export function installContextMenuPressGuard(
  options: ContextMenuPressGuardOptions,
): () => void {
  const doc = options.document ?? (globalThis as { document?: Document }).document ?? null;
  if (!doc || typeof doc.addEventListener !== 'function') return () => {};

  const handle = (event: Event): void => {
    if (!options.isOpen()) return;
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== 'function') return;
    if (!target.closest(MENU_SELECTOR)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  doc.addEventListener('mousedown', handle, true);
  doc.addEventListener('mouseup', handle, true);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    doc.removeEventListener('mousedown', handle, true);
    doc.removeEventListener('mouseup', handle, true);
  };
}
