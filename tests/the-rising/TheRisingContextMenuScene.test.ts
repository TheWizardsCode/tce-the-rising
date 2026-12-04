/**
 * 1916: The Rising — the right-click menu's **scene lifecycle**
 * (RISE-0MWO84GB3005W79O, parent RISE-0MWNEC7QC003KN5W).
 *
 * The model has its own spec (`TheRisingContextMenu`), the DOM overlay too
 * (`TheRisingContextMenuView`), and the renderer/controller wiring a third.
 * This spec pins the piece in between — the seam the scene owns:
 *
 *   - AC1: the menu is created beside the tooltip and destroyed with it;
 *   - AC2: the native `contextmenu` is suppressed on the **game canvas only**;
 *   - AC3: the canvas listener is removed on teardown;
 *   - AC4: opening the menu dismisses any tooltip and paints synchronously;
 *   - AC5: dismissing/closing clears the tooltip bookkeeping and the request;
 *   - AC6: a chosen action dispatches against the **event-time** request, and a
 *     dismissed request can never dispatch a stale action;
 *   - AC7: every dismissal path (Escape, outside click, blur, visibility)
 *     closes without an action and clears the request.
 *
 * Everything is driven through fake DOM globals, so the lifecycle is verified
 * without a Phaser scene, a live renderer or a browser.
 */
import { describe, expect, it } from 'vitest';
import {
  ContextMenuSceneController,
  suppressCanvasContextMenu,
} from '../../src/scenes/TheRisingContextMenuView';
import {
  resolveContextMenuAction,
  type ContextMenuAction,
  type ContextMenuDispatchCommand,
  type ContextMenuRequest,
} from '../../src/TheRisingContextMenu';

type FakeListener = (event: FakeEvent) => void;

interface FakeEvent {
  target?: FakeNode | null;
  key?: string;
  button?: number;
  preventDefault?(): void;
}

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
  addEventListener?(type: string, handler: FakeListener): void;
  removeEventListener?(type: string, handler: FakeListener): void;
  dispatch?(type: string, event?: FakeEvent): FakeEvent;
  contains?(node: FakeNode | null): boolean;
}

/** A fake DOM element with the minimal surface the view touches. */
class FakeElement implements FakeNode {
  /** Kept for readability/debugging; the view only uses the DOM surface. */
  readonly tagName: string;
  readonly style: Record<string, string> = {};
  readonly children: FakeNode[] = [];
  readonly attributes: Record<string, string> = {};
  readonly listeners = new Map<string, Set<FakeListener>>();
  parent: FakeNode | null = null;
  textContent = '';
  tabIndex = -1;
  offsetWidth = 0;
  offsetHeight = 0;
  type = '';
  disabled = false;

  constructor(tag = 'div') {
    this.tagName = tag;
  }

  appendChild(child: FakeNode): FakeNode {
    (child as FakeElement).parent = this;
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
    const withTarget: FakeEvent = { target: this, preventDefault: () => {}, ...event };
    for (const handler of [...(this.listeners.get(type) ?? [])]) handler(withTarget);
    return withTarget;
  }

  contains(node: FakeNode | null): boolean {
    if (!node) return false;
    if (node === this) return true;
    return this.children.some((child) => (child as FakeElement).contains(node));
  }
}

/** A fake document with a body and the global listeners the view registers. */
class FakeDocument {
  readonly body = new FakeElement('body');
  readonly listeners = new Map<string, Set<FakeListener>>();
  hidden = false;

  createElement(): FakeNode {
    return new FakeElement('div');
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
    readonly innerWidth = 800,
    readonly innerHeight = 600,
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

/** A fake game canvas: the only element the suppression may touch. */
class FakeCanvas extends FakeElement {}

/** A `preventDefault` spy that records whether it was called. */
function spyEvent(): { event: FakeEvent; prevented(): boolean } {
  let prevented = false;
  return {
    event: { preventDefault: () => { prevented = true; } },
    prevented: () => prevented,
  };
}

function countListeners(map: Map<string, Set<FakeListener>>): number {
  return [...map.values()].reduce((total, set) => total + set.size, 0);
}

const PLAY_TWO: ContextMenuAction = {
  id: 'play-slot-1',
  label: 'Play to Slot 2',
  enabled: true,
  kind: 'play-to-slot',
  slotIndex: 1,
};

const HAND_DISCARD: ContextMenuAction = {
  id: 'discard',
  label: 'Discard',
  enabled: true,
  kind: 'discard',
};

const MOVE_UP: ContextMenuAction = {
  id: 'move-up',
  label: 'Move up',
  enabled: true,
  kind: 'move-stack-up',
  slotIndex: 4,
};

const MOVE_DOWN: ContextMenuAction = {
  id: 'move-down',
  label: 'Move down',
  enabled: true,
  kind: 'move-stack-down',
  slotIndex: 2,
};

const RETIRE: ContextMenuAction = {
  id: 'retire',
  label: 'Discard',
  enabled: true,
  kind: 'retire',
};

function handRequest(handIndex = 2, actions: readonly ContextMenuAction[] = [PLAY_TWO, HAND_DISCARD]): ContextMenuRequest {
  return {
    screenX: 100,
    screenY: 120,
    model: {
      target: { kind: 'hand-card', handIndex, cardId: 'michael-davitt' },
      detailLines: ['Michael Davitt'],
      detailContent: 'Michael Davitt',
      handIndexes: [handIndex],
      actions,
    },
  };
}

function boardRequest(slotIndex = 2, actions: readonly ContextMenuAction[] = [MOVE_UP, MOVE_DOWN, RETIRE]): ContextMenuRequest {
  return {
    screenX: 240,
    screenY: 260,
    model: {
      target: {
        kind: 'board-stack',
        side: 'player',
        slotIndex,
        cardIds: ['edward-carson'],
      },
      detailLines: ['Edward Carson'],
      detailContent: 'Edward Carson',
      actions,
    },
  };
}

/** Build the controller over fake globals and capture its hooks. */
function setup() {
  const doc = new FakeDocument();
  const win = new FakeWindow();
  const canvas = new FakeCanvas();
  const tooltipDismissals: number[] = [];
  const commands: ContextMenuDispatchCommand[] = [];

  const controller = new ContextMenuSceneController({
    dismissTooltip: () => { tooltipDismissals.push(1); },
    dispatch: (command) => { commands.push(command); },
    document: doc as unknown as Document,
    window: win as unknown as Window,
  });

  const root = doc.body.children[0] as FakeElement;
  root.offsetWidth = 120;
  root.offsetHeight = 80;

  return { doc, win, canvas, controller, tooltipDismissals, commands, root };
}

describe('native context-menu suppression (AC2/AC3)', () => {
  it('cancels the browser menu on the game canvas only', () => {
    const { canvas } = setup();
    const release = suppressCanvasContextMenu(canvas as unknown as EventTarget);

    const canvasEvent = spyEvent();
    canvas.dispatch('contextmenu', canvasEvent.event);
    expect(canvasEvent.prevented()).toBe(true);

    // A page element outside the canvas was never given the listener, so the
    // browser's own menu survives there.
    const page = new FakeElement();
    const pageEvent = spyEvent();
    page.dispatch('contextmenu', pageEvent.event);
    expect(pageEvent.prevented()).toBe(false);

    release();
  });

  it('removes exactly the listener it installed, idempotently', () => {
    const { canvas } = setup();
    const release = suppressCanvasContextMenu(canvas as unknown as EventTarget);
    expect(countListeners(canvas.listeners)).toBe(1);

    release();
    release();

    expect(countListeners(canvas.listeners)).toBe(0);
    const event = spyEvent();
    canvas.dispatch('contextmenu', event.event);
    expect(event.prevented()).toBe(false);
  });

  it('is a no-op for a headless host without a canvas', () => {
    expect(() => suppressCanvasContextMenu(null)()).not.toThrow();
    expect(() => suppressCanvasContextMenu(undefined)()).not.toThrow();
  });
});

describe('menu lifecycle (AC1)', () => {
  it('creates the overlay with the scene, suppresses the canvas and destroys both', () => {
    const { doc, canvas, win, controller, root } = setup();
    controller.attach(canvas as unknown as EventTarget);

    controller.show(handRequest());
    expect(controller.isOpen).toBe(true);
    expect(root.style.display).toBe('block');
    expect(countListeners(canvas.listeners)).toBe(1);

    controller.destroy();

    expect(controller.isOpen).toBe(false);
    expect(doc.body.children).not.toContain(root);
    expect(countListeners(canvas.listeners)).toBe(0);
    expect(countListeners(doc.listeners)).toBe(0);
    expect(countListeners(win.listeners)).toBe(0);
  });

  it('re-attaching never stacks a second canvas listener', () => {
    const { canvas, controller } = setup();

    controller.attach(canvas as unknown as EventTarget);
    controller.attach(canvas as unknown as EventTarget);

    expect(countListeners(canvas.listeners)).toBe(1);
    controller.destroy();
    expect(countListeners(canvas.listeners)).toBe(0);
  });
});

describe('opening supersedes the tooltip (AC4)', () => {
  it('dismisses the tooltip and paints the menu immediately, with no timer', () => {
    const { controller, tooltipDismissals, root } = setup();

    controller.show(handRequest());

    expect(tooltipDismissals).toHaveLength(1);
    expect(controller.isOpen).toBe(true);
    expect(root.style.display).toBe('block');
    expect(root.style.left).toBe('100px');
    expect(root.style.top).toBe('120px');
  });

  it('repaints the same overlay for another event-time request', () => {
    const { controller, root } = setup();

    controller.show(handRequest(2));
    controller.show(boardRequest(3));

    expect(controller.isOpen).toBe(true);
    expect(root.style.display).toBe('block');
    expect(root.style.left).toBe('240px');
    expect(root.style.top).toBe('260px');
  });
});

describe('dismissal clears tooltip bookkeeping and the request (AC5/AC7)', () => {
  it('clears the tooltip on an explicit dismissal without choosing an action', () => {
    const { controller, tooltipDismissals, commands, root } = setup();
    controller.show(handRequest());
    tooltipDismissals.length = 0;
    commands.length = 0;

    controller.dismiss();

    expect(tooltipDismissals.length).toBeGreaterThan(0);
    expect(root.style.display).toBe('none');
    expect(commands).toEqual([]);
  });

  it('clears the tooltip and request on Escape', () => {
    const { controller, doc, tooltipDismissals, commands } = setup();
    controller.attach(null);
    controller.show(handRequest());
    tooltipDismissals.length = 0;

    doc.dispatch('keydown', { key: 'Escape', target: doc.body });

    expect(controller.isOpen).toBe(false);
    expect(tooltipDismissals.length).toBeGreaterThan(0);
    // A stale action after the close is a no-op.
    controller.choose(PLAY_TWO);
    expect(commands).toEqual([]);
  });

  it('clears the tooltip and request on a left-click outside the menu', () => {
    const { controller, doc, tooltipDismissals, commands } = setup();
    controller.show(handRequest());
    tooltipDismissals.length = 0;

    doc.dispatch('pointerdown', { target: doc.createElement(), button: 0 });
    controller.choose(HAND_DISCARD);

    expect(controller.isOpen).toBe(false);
    expect(tooltipDismissals.length).toBeGreaterThan(0);
    expect(commands).toEqual([]);
  });

  it('clears the tooltip and request on window blur', () => {
    const { controller, win, tooltipDismissals, commands } = setup();
    controller.show(handRequest());
    tooltipDismissals.length = 0;

    win.dispatch('blur');
    controller.choose(PLAY_TWO);

    expect(controller.isOpen).toBe(false);
    expect(tooltipDismissals.length).toBeGreaterThan(0);
    expect(commands).toEqual([]);
  });

  it('clears the tooltip and request when the document becomes hidden', () => {
    const { controller, doc, tooltipDismissals, commands } = setup();
    controller.show(handRequest());
    tooltipDismissals.length = 0;

    doc.hidden = true;
    doc.dispatch('visibilitychange', { target: doc.body });
    controller.choose(PLAY_TWO);

    expect(controller.isOpen).toBe(false);
    expect(tooltipDismissals.length).toBeGreaterThan(0);
    expect(commands).toEqual([]);
  });
});

describe('action routing against the event-time request (AC6)', () => {
  it('routes a hand play with the pressed hand index and the slot', () => {
    const { controller, commands } = setup();
    controller.show(handRequest(4));

    controller.choose(PLAY_TWO);

    expect(commands).toEqual([{ kind: 'hand-play', handIndex: 4, slotIndex: 1 }]);
    expect(controller.isOpen).toBe(false);
  });

  it('routes a hand discard', () => {
    const { controller, commands } = setup();
    controller.show(handRequest(1));

    controller.choose(HAND_DISCARD);

    expect(commands).toEqual([{ kind: 'hand-discard', handIndex: 1 }]);
  });

  it('routes stack moves with the whole-stack slot and direction', () => {
    const { controller, commands } = setup();
    controller.show(boardRequest(3));
    controller.choose(MOVE_UP);
    controller.show(boardRequest(3));
    controller.choose(MOVE_DOWN);

    expect(commands).toEqual([
      { kind: 'stack-move', side: 'player', slotIndex: 3, direction: 'up' },
      { kind: 'stack-move', side: 'player', slotIndex: 3, direction: 'down' },
    ]);
  });

  it('routes a whole-stack retire', () => {
    const { controller, commands } = setup();
    controller.show(boardRequest(2));

    controller.choose(RETIRE);

    expect(commands).toEqual([{ kind: 'stack-retire', side: 'player', slotIndex: 2 }]);
  });

  it('dispatches through the view action click and closes the menu first', () => {
    const { controller, doc, commands } = setup();
    controller.show(handRequest(0));
    const root = doc.body.children[0] as FakeElement;
    const actionsNode = root.children[1] as FakeElement;
    const playButton = actionsNode.children[0] as FakeElement;

    playButton.dispatch('click');

    expect(commands).toEqual([{ kind: 'hand-play', handIndex: 0, slotIndex: 1 }]);
    expect(controller.isOpen).toBe(false);
  });

  it('ignores a descriptor that does not belong to the open menu target', () => {
    const { controller, commands } = setup();
    controller.show(handRequest(0));

    controller.choose(RETIRE);

    expect(commands).toEqual([]);
  });

  it('dispatches nothing when no menu is open', () => {
    const { controller, commands } = setup();

    controller.choose(PLAY_TWO);

    expect(commands).toEqual([]);
  });
});

describe('resolveContextMenuAction (model seam)', () => {
  it('maps a hand play descriptor to its hand index and slot', () => {
    expect(resolveContextMenuAction(handRequest(4), PLAY_TWO)).toEqual({
      kind: 'hand-play',
      handIndex: 4,
      slotIndex: 1,
    });
  });

  it('maps a board move descriptor to the stack slot and direction', () => {
    expect(resolveContextMenuAction(boardRequest(3), MOVE_DOWN)).toEqual({
      kind: 'stack-move',
      side: 'player',
      slotIndex: 3,
      direction: 'down',
    });
  });

  it('rejects a descriptor from the other menu kind', () => {
    expect(resolveContextMenuAction(handRequest(0), RETIRE)).toBeNull();
    expect(resolveContextMenuAction(boardRequest(0), PLAY_TWO)).toBeNull();
  });
});
