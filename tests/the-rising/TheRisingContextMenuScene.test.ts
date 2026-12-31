/**
 * 1916: The Rising — the right-click menu's **scene seam**
 * (RISE-0MX231P5D002GSYL, parent epic RISE-0MWNEC7QC003KN5W).
 *
 * The DOM overlay, the scene-lifecycle controller, the canvas-scoped native-menu
 * suppression and the viewport positioner now belong to the engine
 * (`@ui/ContextMenu`); the engine's own spec
 * (`core/tests/ui/ContextMenu.test.ts`) pins their behaviour, so this repo no
 * longer carries a copy of those assertions. What the game still owns — and this
 * spec pins — is the seam between its model and the engine component:
 *
 *   - AC1 of the parent epic: the model request is translated into the engine's
 *     content request unchanged, so the engine paints exactly the detail lines
 *     and the ordered actions the model produced;
 *   - the event-time target travels with the request, so a chosen entry can be
 *     resolved against the entity the player actually pressed;
 *   - a chosen **engine** descriptor (a stable `id` plus copy, with no game
 *     vocabulary) is resolved back into the game's dispatch command by that id,
 *     and anything not offered by the open request's model is a no-op — a stale
 *     or foreign entry can never dispatch a wrong-target action.
 *
 * No DOM and no Phaser scene is involved: both functions are renderer-free, so
 * the seam is verified headlessly.
 */
import { describe, expect, it } from 'vitest';
import {
  resolveContextMenuAction,
  toContextMenuViewRequest,
  type BoardStackMenuModel,
  type ContextMenuAction,
  type ContextMenuRequest,
  type HandCardMenuModel,
} from '../../src/TheRisingContextMenu';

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

function handRequest(
  handIndex = 2,
  actions: readonly ContextMenuAction[] = [PLAY_TWO, HAND_DISCARD],
): ContextMenuRequest {
  const model: HandCardMenuModel = {
    target: { kind: 'hand-card', handIndex, cardId: 'michael-davitt' },
    detailLines: ['Michael Davitt', 'Strength 2'],
    detailContent: 'Michael Davitt\nStrength 2',
    handIndexes: [handIndex],
    actions,
  };
  return { model, screenX: 100, screenY: 120 };
}

function boardRequest(
  slotIndex = 2,
  actions: readonly ContextMenuAction[] = [MOVE_UP, MOVE_DOWN, RETIRE],
): ContextMenuRequest {
  const model: BoardStackMenuModel = {
    target: {
      kind: 'board-stack',
      side: 'player',
      slotIndex,
      cardIds: ['edward-carson'],
    },
    detailLines: ['Edward Carson', 'Stack strength 1'],
    detailContent: 'Edward Carson\nStack strength 1',
    actions,
  };
  return { model, screenX: 240, screenY: 260 };
}

describe('toContextMenuViewRequest — the game model becomes engine content', () => {
  it('carries the detail lines and the ordered actions unchanged', () => {
    const request = handRequest(4);

    const engineRequest = toContextMenuViewRequest(request);

    expect(engineRequest.content.detailLines).toEqual(request.model.detailLines);
    expect(engineRequest.content.actions).toEqual(request.model.actions);
  });

  it('carries the pointer position through untouched', () => {
    const engineRequest = toContextMenuViewRequest(boardRequest(3));

    expect(engineRequest.screenX).toBe(240);
    expect(engineRequest.screenY).toBe(260);
  });

  it('carries the event-time target so a chosen entry resolves against it', () => {
    expect(toContextMenuViewRequest(handRequest(4)).target).toEqual({
      kind: 'hand-card',
      handIndex: 4,
      cardId: 'michael-davitt',
    });
    expect(toContextMenuViewRequest(boardRequest(3)).target).toEqual({
      kind: 'board-stack',
      side: 'player',
      slotIndex: 3,
      cardIds: ['edward-carson'],
    });
  });
});

describe('resolveContextMenuAction — an engine descriptor resolves by id (model seam)', () => {
  it('maps a hand play descriptor to its hand index and slot', () => {
    expect(resolveContextMenuAction(handRequest(4), PLAY_TWO)).toEqual({
      kind: 'hand-play',
      handIndex: 4,
      slotIndex: 1,
    });
  });

  it('maps a hand discard descriptor to the pressed hand index', () => {
    expect(resolveContextMenuAction(handRequest(0), HAND_DISCARD)).toEqual({
      kind: 'hand-discard',
      handIndex: 0,
    });
  });

  it('maps a board move descriptor to the stack slot and direction', () => {
    expect(resolveContextMenuAction(boardRequest(3), MOVE_DOWN)).toEqual({
      kind: 'stack-move',
      side: 'player',
      slotIndex: 3,
      direction: 'down',
    });
    expect(resolveContextMenuAction(boardRequest(3), MOVE_UP)).toEqual({
      kind: 'stack-move',
      side: 'player',
      slotIndex: 3,
      direction: 'up',
    });
  });

  it('maps a board retire descriptor to the stack slot', () => {
    expect(resolveContextMenuAction(boardRequest(1), RETIRE)).toEqual({
      kind: 'stack-retire',
      side: 'player',
      slotIndex: 1,
    });
  });

  it('accepts the engine descriptor shape, which carries only the stable id', () => {
    // `ContextMenuSceneController` hands the host the engine's own descriptor
    // type (id + label + optional enabled/reason) — no game vocabulary.
    const engineDescriptor = { id: 'play-slot-1', label: 'Play to Slot 2' } as const;

    expect(resolveContextMenuAction(handRequest(4), engineDescriptor)).toEqual({
      kind: 'hand-play',
      handIndex: 4,
      slotIndex: 1,
    });
  });

  it('resolves against the request model, not the descriptor, so a shifted hand is honoured', () => {
    // The engine hands back the descriptor the host supplied for the *painted*
    // request; the resolution always reads the event-time request's own model.
    const rebuilt = handRequest(0);

    expect(resolveContextMenuAction(rebuilt, PLAY_TWO)).toEqual({
      kind: 'hand-play',
      handIndex: 0,
      slotIndex: 1,
    });
  });

  it('rejects a descriptor from the other menu kind', () => {
    expect(resolveContextMenuAction(handRequest(0), RETIRE)).toBeNull();
    expect(resolveContextMenuAction(boardRequest(0), PLAY_TWO)).toBeNull();
  });

  it('rejects a stale descriptor that the open request does not offer', () => {
    const stale = { id: 'play-slot-4', label: 'Play to Slot 5' } as const;

    expect(resolveContextMenuAction(handRequest(0), stale)).toBeNull();
  });
});
