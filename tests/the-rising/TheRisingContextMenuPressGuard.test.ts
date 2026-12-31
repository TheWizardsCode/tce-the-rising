/**
 * 1916: The Rising — context-menu press consumption
 * (RISE-0MX231P5D002GSYL, guarding shipped fix RISE-0MX4IYV2L0004ZHG).
 *
 * The engine's `ui/ContextMenu` owns the overlay, but its published release does
 * not yet consume the press/release that lands on its own entries. Phaser's
 * `MouseManager` installs **window-level** `mousedown`/`mouseup` handlers
 * (`input.windowEvents` defaults to true) that process any event whose `target`
 * is not the canvas, skipping only `event.defaultPrevented` — so an unconsumed
 * press on a menu entry is hit-tested against the board behind the menu, which
 * selects the card there and repaints, dismissing the menu before the entry's
 * own `click` runs.
 *
 * This spec pins the game's interim guard until the engine absorbs it
 * (`CG-0MXGTEAXF006334J`):
 *
 *   - a press/release **inside** an open menu is default-prevented and kept off
 *     the window-level listeners;
 *   - the same events **outside** the menu, or while the menu is closed, are
 *     untouched (so the engine's own outside-press dismissal still works);
 *   - the guard listens in the capture phase (ahead of Phaser's window
 *     listeners) and its disposer removes exactly what it added.
 *
 * Driven through a fake document, so the behaviour is verified without a DOM,
 * a Phaser scene or a live renderer.
 */
import { describe, expect, it } from 'vitest';
import { installContextMenuPressGuard } from '../../src/scenes/TheRisingContextMenuPressGuard';

type FakeListener = (event: FakeEvent) => void;

interface FakeEvent {
  target?: FakeNode | null;
  defaultPrevented?: boolean;
  propagationStopped?: boolean;
  preventDefault?(): void;
  stopPropagation?(): void;
}

interface FakeNode {
  closest?(selector: string): FakeNode | null;
}

/** A fake DOM element whose `closest` recognises the menu root's subtree. */
class FakeElement implements FakeNode {
  readonly attributes: Record<string, string>;

  constructor(attributes: Record<string, string> = {}) {
    this.attributes = attributes;
  }

  closest(selector: string): FakeNode | null {
    if (selector !== '[role="menu"]') return null;
    return this.attributes.role === 'menu' ? this : this.menuAncestor;
  }

  /** The ancestor that carries `role="menu"`, when this node is inside one. */
  menuAncestor: FakeNode | null = null;
}

/** A fake document that records the listeners the guard installs. */
class FakeDocument {
  readonly listeners: Array<{
    type: string;
    handler: FakeListener;
    capture: boolean;
    removed: boolean;
  }> = [];

  addEventListener(type: string, handler: FakeListener, capture = false): void {
    this.listeners.push({ type, handler, capture, removed: false });
  }

  removeEventListener(type: string, handler: FakeListener, capture = false): void {
    const match = this.listeners.find(
      (entry) => !entry.removed && entry.type === type && entry.handler === handler && entry.capture === capture,
    );
    if (match) match.removed = true;
  }

  /** The live (not removed) listeners for an event type. */
  live(type: string): FakeListener[] {
    return this.listeners
      .filter((entry) => !entry.removed && entry.type === type)
      .map((entry) => entry.handler);
  }
}

/** A fake event with the two cancel/propagation flags the guard touches. */
function fakeEvent(target: FakeNode | null): FakeEvent {
  const event: FakeEvent = {
    target,
    defaultPrevented: false,
    propagationStopped: false,
    preventDefault: () => {
      event.defaultPrevented = true;
    },
    stopPropagation: () => {
      event.propagationStopped = true;
    },
  };
  return event;
}

/** The menu root and one of its entries, plus a card behind the menu. */
function fixture() {
  const root = new FakeElement({ role: 'menu' });
  const entry = new FakeElement({ role: 'menuitem' });
  entry.menuAncestor = root;
  const cardBehind = new FakeElement();
  const doc = new FakeDocument();
  return { root, entry, cardBehind, doc };
}

describe('context-menu press guard — an open menu consumes its own press (RISE-0MX4IYV2L0004ZHG)', () => {
  it('default-prevents and stops a mousedown that lands on a menu entry', () => {
    const { entry, doc } = fixture();
    installContextMenuPressGuard({ document: doc as unknown as Document, isOpen: () => true });

    const press = fakeEvent(entry);
    for (const handler of doc.live('mousedown')) handler(press);

    expect(press.defaultPrevented, 'the press would reach Phaser untouched').toBe(true);
    expect(press.propagationStopped, 'the press would reach the window listeners').toBe(true);
  });

  it('default-prevents and stops the matching mouseup', () => {
    const { entry, doc } = fixture();
    installContextMenuPressGuard({ document: doc as unknown as Document, isOpen: () => true });

    const release = fakeEvent(entry);
    for (const handler of doc.live('mouseup')) handler(release);

    expect(release.defaultPrevented).toBe(true);
    expect(release.propagationStopped).toBe(true);
  });

  it('listens in the capture phase, ahead of the window-level game listeners', () => {
    const { doc } = fixture();
    installContextMenuPressGuard({ document: doc as unknown as Document, isOpen: () => true });

    const installed = doc.listeners.filter((entry) => !entry.removed);
    expect(installed.map((entry) => entry.type).sort()).toEqual(['mousedown', 'mouseup']);
    expect(installed.every((entry) => entry.capture)).toBe(true);
  });

  it('leaves a press outside the menu untouched, so the engine can dismiss on it', () => {
    const { cardBehind, doc } = fixture();
    installContextMenuPressGuard({ document: doc as unknown as Document, isOpen: () => true });

    const press = fakeEvent(cardBehind);
    for (const handler of doc.live('mousedown')) handler(press);
    const release = fakeEvent(cardBehind);
    for (const handler of doc.live('mouseup')) handler(release);

    expect(press.defaultPrevented).toBe(false);
    expect(press.propagationStopped).toBe(false);
    expect(release.defaultPrevented).toBe(false);
    expect(release.propagationStopped).toBe(false);
  });

  it('is inert while no menu is open, even over a menu node', () => {
    const { entry, doc } = fixture();
    installContextMenuPressGuard({ document: doc as unknown as Document, isOpen: () => false });

    const press = fakeEvent(entry);
    for (const handler of doc.live('mousedown')) handler(press);

    expect(press.defaultPrevented).toBe(false);
    expect(press.propagationStopped).toBe(false);
  });

  it('ignores a target that cannot be matched (a bare event target)', () => {
    const { doc } = fixture();
    installContextMenuPressGuard({ document: doc as unknown as Document, isOpen: () => true });

    const press = fakeEvent({});
    expect(() => {
      for (const handler of doc.live('mousedown')) handler(press);
    }).not.toThrow();
    expect(press.defaultPrevented).toBe(false);
  });

  it('removes exactly its own listeners on disposal, idempotently', () => {
    const { doc } = fixture();
    const release = installContextMenuPressGuard({
      document: doc as unknown as Document,
      isOpen: () => true,
    });

    expect(doc.listeners).toHaveLength(2);
    release();
    release();

    expect(doc.live('mousedown')).toEqual([]);
    expect(doc.live('mouseup')).toEqual([]);
    expect(doc.listeners.every((entry) => entry.removed)).toBe(true);
  });

  it('is a no-op in a host without a document (a headless scene)', () => {
    const release = installContextMenuPressGuard({ document: null, isOpen: () => true });

    expect(() => release()).not.toThrow();
  });
});
