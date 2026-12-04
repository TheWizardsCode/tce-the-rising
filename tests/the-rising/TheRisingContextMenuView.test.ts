/**
 * 1916: The Rising — context-menu DOM view
 * (RISE-0MWO84E2B006V9FR, parent RISE-0MWNEC7QC003KN5W).
 *
 * The right-click menu is split into a renderer-free model
 * (`TheRisingContextMenu`, pinned headlessly by its own spec) and this **DOM
 * view**: it paints a model at the pointer, routes an action choice back by its
 * stable id, dismisses on every required path, and clamps itself fully inside
 * the viewport with the tooltip's shared placement helper.
 *
 * These specs drive that view through an injected fake document/window (the
 * project's unit project has no DOM), covering:
 *
 *   - AC1: detail lines followed by the model's actions; omitted actions absent;
 *   - AC2: entries are focusable and a click / Enter / Space invokes the
 *     callback with the action's stable id;
 *   - AC3: every dismissal path closes without an action — Escape, outside
 *     left/right click, re-open on another card, explicit repaint dismissal,
 *     window blur and a hidden document;
 *   - AC4: the pointer placement flips and clamps at all four edges (and falls
 *     back where no viewport is available), using the tooltip's helper;
 *   - AC5: `show` paints synchronously and `destroy` removes the node and every
 *     listener;
 *   - press consumption (RISE-0MX4IYV2L0004ZHG): a press/release inside the
 *     overlay is default-prevented and stopped before it can reach the game
 *     input layer, while the entry's own `click` still chooses exactly once and
 *     every dismissal path is unaffected.
 */
import { describe, expect, it } from 'vitest';
import {
  ContextMenuView,
  computeContextMenuPosition,
  type ContextMenuViewContent,
} from '../../src/scenes/TheRisingContextMenuView';
import type { ContextMenuAction } from '../../src/TheRisingContextMenu';

/** A listener registered on a fake node/document/window. */
type FakeListener = (event: FakeEvent) => void;

/** The event shape the view reads (a superset of what each path needs). */
interface FakeEvent {
  target?: FakeNode | null;
  key?: string;
  button?: number;
  /** Set when a listener called `preventDefault()`. */
  defaultPrevented?: boolean;
  /** Set when a listener called `stopPropagation()`. */
  propagationStopped?: boolean;
  preventDefault?(): void;
  stopPropagation?(): void;
}

/** The minimal node surface the view touches. */
interface FakeNode {
  style: Record<string, string>;
  textContent: string;
  children: FakeNode[];
  offsetWidth: number;
  offsetHeight: number;
  tabIndex: number;
  appendChild?(child: FakeNode): FakeNode;
  removeChild?(child: FakeNode): FakeNode;
  remove?(): void;
  setAttribute?(name: string, value: string): void;
  getAttribute?(name: string): string | null;
  addEventListener?(type: string, handler: FakeListener, capture?: boolean): void;
  removeEventListener?(type: string, handler: FakeListener, capture?: boolean): void;
  dispatch?(type: string, event?: FakeEvent): FakeEvent;
  contains?(node: FakeNode | null): boolean;
}

/** A fake DOM element, just sufficient for the view. */
class FakeElement implements FakeNode {
  readonly tagName: string;
  readonly style: Record<string, string> = {};
  readonly children: FakeNode[] = [];
  parent: FakeNode | null = null;
  textContent = '';
  readonly attributes: Record<string, string> = {};
  readonly listeners = new Map<string, Set<FakeListener>>();
  tabIndex = -1;
  offsetWidth = 0;
  offsetHeight = 0;
  type = '';
  disabled = false;

  constructor(tag: string) {
    this.tagName = tag.toLowerCase();
  }

  appendChild(child: FakeNode): FakeNode {
    const node = child as FakeElement;
    node.parent = this;
    this.children.push(child);
    return child;
  }

  removeChild(child: FakeNode): FakeNode {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    (child as FakeElement).parent = null;
    return child;
  }

  remove(): void {
    this.parent?.removeChild?.(this);
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }

  addEventListener(type: string, handler: FakeListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(handler);
  }

  removeEventListener(type: string, handler: FakeListener): void {
    this.listeners.get(type)?.delete(handler);
  }

  dispatch(type: string, event: FakeEvent = {}): FakeEvent {
    const withTarget: FakeEvent = { target: this, ...event };
    // Record what a listener did to the event, so a spec can assert that the
    // overlay consumed its own press/release (RISE-0MX4IYV2L0004ZHG).
    withTarget.defaultPrevented = false;
    withTarget.propagationStopped = false;
    withTarget.preventDefault = () => {
      withTarget.defaultPrevented = true;
    };
    withTarget.stopPropagation = () => {
      withTarget.propagationStopped = true;
    };
    for (const handler of [...(this.listeners.get(type) ?? [])]) handler(withTarget);
    return withTarget;
  }

  contains(node: FakeNode | null): boolean {
    if (!node) return false;
    if (node === this) return true;
    return this.children.some((child) => (child as FakeElement).contains(node));
  }
}

/** A fake document: a body plus the three global listeners the view registers. */
class FakeDocument {
  readonly body = new FakeElement('body');
  readonly listeners = new Map<string, Set<FakeListener>>();
  hidden = false;

  createElement(tag: string): FakeNode {
    return new FakeElement(tag);
  }

  addEventListener(type: string, handler: FakeListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(handler);
  }

  removeEventListener(type: string, handler: FakeListener): void {
    this.listeners.get(type)?.delete(handler);
  }

  dispatch(type: string, event: FakeEvent = {}): FakeEvent {
    const withTarget: FakeEvent = { preventDefault: () => {}, ...event };
    for (const handler of [...(this.listeners.get(type) ?? [])]) handler(withTarget);
    return withTarget;
  }
}

/** A fake window providing the blur listener and the viewport size. */
class FakeWindow {
  readonly listeners = new Map<string, Set<FakeListener>>();
  constructor(
    readonly innerWidth: number,
    readonly innerHeight: number,
  ) {}

  addEventListener(type: string, handler: FakeListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(handler);
  }

  removeEventListener(type: string, handler: FakeListener): void {
    this.listeners.get(type)?.delete(handler);
  }

  dispatch(type: string): void {
    for (const handler of [...(this.listeners.get(type) ?? [])]) handler({});
  }
}

/** The menu model a hand card would produce, reduced to the view's surface. */
function handMenuContent(): ContextMenuViewContent {
  return {
    detailLines: [
      'Anna Parnell',
      'Dates: 1852-1911',
      'Era: The Land War',
      'Strength: 2',
      'A relentless organiser of the Ladies Land League.',
    ],
    actions: [
      { id: 'play-slot-0', label: 'Play to Slot 1', enabled: true, kind: 'play-to-slot', slotIndex: 0 },
      { id: 'discard', label: 'Discard', enabled: true, kind: 'discard' },
    ],
  };
}

/** Build a view over fake globals and expose the nodes it created. */
function setup(
  options: {
    viewportWidth?: number;
    viewportHeight?: number;
    rootWidth?: number;
    rootHeight?: number;
  } = {},
) {
  const doc = new FakeDocument();
  const win = new FakeWindow(options.viewportWidth ?? 800, options.viewportHeight ?? 600);
  const chosen: string[] = [];
  const chosenActions: ContextMenuAction[] = [];
  const view = new ContextMenuView({
    onAction: (actionId, action) => {
      chosen.push(actionId);
      chosenActions.push(action);
    },
    document: doc as unknown as Document,
    window: win as unknown as Window,
  });

  const root = doc.body.children[0] as FakeElement;
  root.offsetWidth = options.rootWidth ?? 120;
  root.offsetHeight = options.rootHeight ?? 80;
  const detail = root.children[0] as FakeElement;
  const actionList = root.children[1] as FakeElement;

  return { doc, win, chosen, chosenActions, view, root, detail, actionList };
}

/** How many listeners remain on a fake listener map. */
function listenerCount(map: Map<string, Set<FakeListener>>): number {
  return [...map.values()].reduce((total, set) => total + set.size, 0);
}

describe('ContextMenuView — paint (AC1)', () => {
  it('paints the detail block followed by the model actions, omitted actions absent', () => {
    const { detail, actionList, root, view } = setup();

    view.show(handMenuContent(), 100, 100);

    expect(root.style.display).toBe('block');
    expect(detail.textContent).toBe(
      [
        'Anna Parnell',
        'Dates: 1852-1911',
        'Era: The Land War',
        'Strength: 2',
        'A relentless organiser of the Ladies Land League.',
      ].join('\n'),
    );
    // Detail block first, action entries second.
    expect(root.children[0]).toBe(detail);
    expect(root.children[1]).toBe(actionList);
    expect(actionList.children.map((child) => child.textContent)).toEqual([
      'Play to Slot 1',
      'Discard',
    ]);
    // An action the model omitted is never painted.
    expect(actionList.children.some((child) => child.textContent === 'Move up')).toBe(false);
    expect(view.isOpen).toBe(true);
  });

  it('replaces the actions on re-show rather than accumulating them', () => {
    const { actionList, view } = setup();

    view.show(handMenuContent(), 100, 100);
    view.show(handMenuContent(), 120, 120);

    expect(actionList.children).toHaveLength(2);
    expect(actionList.children.map((child) => child.textContent)).toEqual([
      'Play to Slot 1',
      'Discard',
    ]);
  });

  it('paints a details-only model with no action entries', () => {
    const { actionList, view } = setup();

    view.show({ detailLines: ['Just the facts'], actions: [] }, 10, 10);

    expect(actionList.children).toHaveLength(0);
  });
});

describe('ContextMenuView — action selection (AC2)', () => {
  it('makes each entry focusable with an accessible role', () => {
    const { actionList, view } = setup();
    view.show(handMenuContent(), 100, 100);

    for (const entry of actionList.children) {
      expect(entry.getAttribute?.('role')).toBe('menuitem');
      expect(entry.tabIndex).toBe(0);
    }
  });

  it('invokes the callback with the stable id on a click and closes', () => {
    const { actionList, chosen, chosenActions, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    actionList.children[0].dispatch?.('click', { target: actionList.children[0] });

    expect(chosen).toEqual(['play-slot-0']);
    // The full descriptor is threaded through too, so a dispatcher routes by
    // `kind`/`slotIndex` instead of parsing the id (RISE-0MWO84FJP0019WPR).
    expect(chosenActions).toEqual([
      expect.objectContaining({ id: 'play-slot-0', kind: 'play-to-slot', slotIndex: 0 }),
    ]);
    expect(root.style.display).toBe('none');
    expect(view.isOpen).toBe(false);
  });

  it('invokes the callback on Enter and on Space over a focused entry', () => {
    const { actionList, chosen, view } = setup();
    view.show(handMenuContent(), 100, 100);

    actionList.children[1].dispatch?.('keydown', { key: 'Enter', target: actionList.children[1] });
    expect(chosen).toEqual(['discard']);

    view.show(handMenuContent(), 100, 100);
    actionList.children[0].dispatch?.('keydown', { key: ' ', target: actionList.children[0] });
    expect(chosen).toEqual(['discard', 'play-slot-0']);
  });

  it('ignores every other key on a focused entry', () => {
    const { actionList, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    actionList.children[0].dispatch?.('keydown', { key: 'a', target: actionList.children[0] });

    expect(chosen).toEqual([]);
    expect(root.style.display).toBe('block');
  });
});

describe('ContextMenuView — dismissal (AC3)', () => {
  it('dismisses on Escape without choosing an action', () => {
    const { doc, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    doc.dispatch('keydown', { key: 'Escape', target: doc.body });

    expect(root.style.display).toBe('none');
    expect(chosen).toEqual([]);
  });

  it('dismisses on a left-click outside the menu', () => {
    const { doc, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);
    const outside = doc.createElement('div');

    doc.dispatch('pointerdown', { target: outside, button: 0 });

    expect(root.style.display).toBe('none');
    expect(chosen).toEqual([]);
  });

  it('dismisses on a right-click outside the menu', () => {
    const { doc, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);
    const outside = doc.createElement('div');

    doc.dispatch('pointerdown', { target: outside, button: 2 });

    expect(root.style.display).toBe('none');
    expect(chosen).toEqual([]);
  });

  it('does not dismiss on a click inside the menu', () => {
    const { doc, chosen, detail, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    doc.dispatch('pointerdown', { target: detail, button: 0 });

    expect(root.style.display).toBe('block');
    expect(chosen).toEqual([]);
  });

  it('re-opens for another card (repaint) and dismisses the previous content', () => {
    const { detail, actionList, chosen, view } = setup();
    view.show(handMenuContent(), 100, 100);

    view.show(
      {
        detailLines: ['Edward Carson', 'Strength: 3'],
        actions: [{ id: 'retire', label: 'Discard', enabled: true, kind: 'retire' }],
      },
      200,
      200,
    );

    expect(detail.textContent).toBe('Edward Carson\nStrength: 3');
    expect(actionList.children.map((child) => child.textContent)).toEqual(['Discard']);
    expect(chosen).toEqual([]);
  });

  it('dismisses explicitly on a board repaint / target leaving play, with no action', () => {
    const { chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    view.dismiss();

    expect(root.style.display).toBe('none');
    expect(chosen).toEqual([]);
  });

  it('dismisses on window blur without choosing an action', () => {
    const { win, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    win.dispatch('blur');

    expect(root.style.display).toBe('none');
    expect(chosen).toEqual([]);
  });

  it('dismisses when the document becomes hidden', () => {
    const { doc, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    doc.hidden = true;
    doc.dispatch('visibilitychange', { target: doc.body });

    expect(root.style.display).toBe('none');
    expect(chosen).toEqual([]);
  });

  it('does not dismiss when visibility changes to visible', () => {
    const { doc, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    doc.hidden = false;
    doc.dispatch('visibilitychange', { target: doc.body });

    expect(root.style.display).toBe('block');
  });

  it('ignores dismissal input when the menu is closed', () => {
    const { doc, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);
    view.dismiss();

    doc.dispatch('keydown', { key: 'Escape', target: doc.body });
    doc.dispatch('pointerdown', { target: doc.createElement('div'), button: 0 });

    expect(root.style.display).toBe('none');
    expect(chosen).toEqual([]);
  });
});

describe('ContextMenuView — press consumption (RISE-0MX4IYV2L0004ZHG)', () => {
  it('consumes a press and release on an action entry', () => {
    const { actionList, root, view } = setup();
    view.show(handMenuContent(), 100, 100);
    const entry = actionList.children[1];

    const press = root.dispatch?.('mousedown', { target: entry })!;
    const release = root.dispatch?.('mouseup', { target: entry })!;

    // Phaser's window-level `mousedown`/`mouseup` handlers only process an
    // event whose `defaultPrevented` is false; consuming it here (and stopping
    // it before it reaches the window) keeps the game input layer from
    // hit-testing the card behind the menu.
    expect(press.defaultPrevented).toBe(true);
    expect(press.propagationStopped).toBe(true);
    expect(release.defaultPrevented).toBe(true);
    expect(release.propagationStopped).toBe(true);
  });

  it('consumes a press anywhere inside the overlay, not only on an entry', () => {
    const { detail, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    const press = root.dispatch?.('mousedown', { target: detail })!;

    expect(press.defaultPrevented).toBe(true);
    expect(press.propagationStopped).toBe(true);
  });

  it('leaves the derived click free to choose the action exactly once', () => {
    const { actionList, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);
    const entry = actionList.children[0];

    // The browser's real sequence: press, release, then the derived `click`.
    root.dispatch?.('mousedown', { target: entry });
    root.dispatch?.('mouseup', { target: entry });
    entry.dispatch?.('click', { target: entry });

    expect(chosen).toEqual(['play-slot-0']);
    expect(view.isOpen).toBe(false);
  });

  it('does not consume a press once the menu is closed', () => {
    const { actionList, root, view } = setup();
    view.show(handMenuContent(), 100, 100);
    view.dismiss();
    const entry = actionList.children[0];

    const press = root.dispatch?.('mousedown', { target: entry })!;

    expect(press.defaultPrevented).toBe(false);
    expect(press.propagationStopped).toBe(false);
  });

  it('still dismisses on an outside press now that inside presses are consumed', () => {
    const { actionList, doc, chosen, root, view } = setup();
    view.show(handMenuContent(), 100, 100);

    // An inside press is consumed and does not dismiss ...
    root.dispatch?.('mousedown', { target: actionList.children[0] });
    expect(root.style.display).toBe('block');
    expect(chosen).toEqual([]);

    // ... while a press outside the overlay still dismisses it.
    doc.dispatch('pointerdown', { target: doc.createElement('div'), button: 0 });

    expect(root.style.display).toBe('none');
    expect(chosen).toEqual([]);
  });
});

describe('ContextMenuView — viewport placement (AC4)', () => {
  const base = { menuWidth: 120, menuHeight: 80, viewportWidth: 800, viewportHeight: 600 };

  it('opens at the pointer when it fits', () => {
    expect(computeContextMenuPosition({ ...base, screenX: 100, screenY: 100 })).toEqual({
      x: 100,
      y: 100,
    });
  });

  it('flips left at the right edge', () => {
    expect(computeContextMenuPosition({ ...base, screenX: 780, screenY: 100 })).toEqual({
      x: 660,
      y: 100,
    });
  });

  it('flips above at the bottom edge', () => {
    expect(computeContextMenuPosition({ ...base, screenX: 100, screenY: 580 })).toEqual({
      x: 100,
      y: 500,
    });
  });

  it('flips and clamps in the bottom-right corner', () => {
    expect(computeContextMenuPosition({ ...base, screenX: 2000, screenY: 2000 })).toEqual({
      x: 676,
      y: 516,
    });
  });

  it('clamps to the margin at the top-left corner', () => {
    expect(computeContextMenuPosition({ ...base, screenX: -20, screenY: -20 })).toEqual({
      x: 4,
      y: 4,
    });
  });

  it('pins an oversized menu to the margin (documented oversize behaviour)', () => {
    expect(
      computeContextMenuPosition({
        menuWidth: 900,
        menuHeight: 700,
        viewportWidth: 800,
        viewportHeight: 600,
        screenX: 400,
        screenY: 300,
      }),
    ).toEqual({ x: 4, y: 4 });
  });

  it('positions the painted node inside the viewport at the bottom-right corner', () => {
    const { root, view } = setup({ viewportWidth: 800, viewportHeight: 600 });

    view.show(handMenuContent(), 780, 580);

    expect(root.style.left).toBe('660px');
    expect(root.style.top).toBe('500px');
  });

  it('falls back to the pointer position when no viewport is available', () => {
    const { root, view } = setup({ viewportWidth: 0, viewportHeight: 0 });

    view.show(handMenuContent(), 42, 24);

    expect(root.style.left).toBe('42px');
    expect(root.style.top).toBe('24px');
  });
});

describe('ContextMenuView — teardown (AC5)', () => {
  it('paints synchronously with no animation dependency', () => {
    const { root, view } = setup();

    view.show(handMenuContent(), 100, 100);

    expect(root.style.display).toBe('block');
    expect(root.style.left).toBe('100px');
    expect(root.style.top).toBe('100px');
  });

  it('removes the node and every registered listener on destroy', () => {
    const { doc, win, root, view } = setup();
    view.show(handMenuContent(), 100, 100);
    expect(listenerCount(doc.listeners)).toBeGreaterThan(0);
    expect(listenerCount(win.listeners)).toBeGreaterThan(0);

    view.destroy();

    expect(doc.body.children).not.toContain(root);
    expect(listenerCount(doc.listeners)).toBe(0);
    expect(listenerCount(win.listeners)).toBe(0);
    expect(view.isOpen).toBe(false);
  });

  it('is idempotent and inert after destroy', () => {
    const { doc, view } = setup();
    view.destroy();
    view.destroy();

    expect(() => view.show(handMenuContent(), 10, 10)).not.toThrow();
    expect(() => view.dismiss()).not.toThrow();
    expect(doc.body.children).toHaveLength(0);
  });
});
