/**
 * 1916: The Rising — no-battle moment sweep presentation wiring
 * (RISE-0MX0J5U5Y001ZI8G AC2).
 *
 * The pure transition sweeps an undefended moment to its owner's discard pile,
 * and this spec pins the controller wiring that makes the removal visible:
 *
 * - the sweep is recorded in the transcript and live event feed as
 *   `moment-swept` at the placement's commit point;
 * - the animator's sweep beat is driven from the swept slot to the **owner's**
 *   discard pile centre;
 * - both directions are presented (a player placement sweeping an
 *   adversary-owned moment, and an adversary placement sweeping a player-owned
 *   moment).
 *
 * The harness is the headless controller idiom used by the draw-moment suite:
 * the Phaser scene and `@ui` primitives are mocked, the rules, emitter and
 * transcript stay real, and the renderer/animator are proxies with the touched
 * surfaces declared.
 *
 * @module tests/the-rising/TheRisingMomentSweepPresentation.test
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));
vi.mock('@ui', () => ({
  createDragDropManager: vi.fn(() => ({
    registerDraggable: vi.fn(),
    registerDropZone: vi.fn(),
    unregisterDraggable: vi.fn(),
    unregisterDropZone: vi.fn(),
    destroy: vi.fn(),
  })),
}));

import { GameEventEmitter } from '@core-engine/GameEventEmitter';
import { MOMENT_CARDS, ROSTER } from '../../src/TheRisingContent';
import { createInitialState, type RisingState } from '../../src/TheRisingState';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import { TheRisingTranscriptRecorder } from '../../src/TheRisingTranscript';
import { captureEvents } from './risingEventsHarness';
import { ADVERSARY_CHAMPION_ID, CHAMPION_ID } from './momentFixtures';

const ADVERSARY_MOMENT = MOMENT_CARDS.find(
  (card) => card.id === 'moment-king-john-1210',
)!;
const PLAYER_MOMENT = MOMENT_CARDS.find(
  (card) => card.id === 'moment-strongbow-waterford',
)!;

function makeController(initial: RisingState) {
  let current = initial;
  const ghosts: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const renderer = new Proxy(
    {
      setState: vi.fn(),
      refreshAll: vi.fn(),
      getLayout: () => ({
        drawDeck: { center: { x: 10, y: 20 } },
        discard: { center: { x: 100, y: 200 } },
        adversaryDeck: { center: { x: 12, y: 22 } },
        adversaryDiscard: { center: { x: 300, y: 400 } },
        hand: { center: { x: 0, y: 0 } },
        adversaryHand: { center: { x: 0, y: 0 } },
        adversaryHandArea: { center: { x: 0, y: 0 } },
      }),
      boardSlots: () =>
        Array.from({ length: 5 }, (_value, index) => ({ x: index * 100, y: 250 })),
      handView: {
        getBasePosition: () => undefined,
        getSprites: () => [],
      },
      adversaryHandView: {
        getBasePosition: () => undefined,
        getSprites: () => [],
      },
      findSpiritSprite: () => undefined,
      findAdversarySprite: () => undefined,
      findBoardCard: () => undefined,
      findBoardCardAtSlot: () => undefined,
      findBoardStack: () => [],
      boardCardSlotIndex: () => undefined,
      boardRow: () => undefined,
      createMomentDiscardFlightGhost: vi.fn(() => {
        const ghost = { destroy: vi.fn() };
        ghosts.push(ghost);
        return ghost;
      }),
      holdDiscardPile: vi.fn(),
      releaseDiscardPile: vi.fn(),
    },
    {
      get(target, prop, receiver) {
        if (prop in target) return Reflect.get(target, prop, receiver);
        return vi.fn();
      },
    },
  );
  const animator = new Proxy(
    {
      reducedMotion: true,
      rejectPlacement: vi.fn(),
      sweepMomentFromSlot: vi.fn((_options: Record<string, unknown>) => ({
        tween: { stop: vi.fn() },
        landing: Promise.resolve(),
      })),
    },
    {
      get(target, prop, receiver) {
        if (prop in target) return Reflect.get(target, prop, receiver);
        return vi.fn();
      },
    },
  );
  const makeZone = () => {
    const zone = {
      setInteractive: () => zone,
      setRectangleDropZone: () => zone,
      setName: () => zone,
      on: () => zone,
      destroy: () => undefined,
    };
    return zone;
  };
  const scene = {
    time: { delayedCall: vi.fn() },
    tweens: { add: vi.fn() },
    add: { zone: makeZone, existing: vi.fn() },
  } as never;
  const emitter = new GameEventEmitter();
  const capture = captureEvents(emitter);
  const transcript = new TheRisingTranscriptRecorder(initial);
  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    transcript,
    gameEvents: emitter,
  });
  return { controller, renderer, animator, transcript, capture, ghosts, get state() { return current; } };
}

function stateWithMoment(
  side: 'player' | 'adversary',
  momentId: string,
  hand: readonly string[],
  adversaryHand: readonly string[],
): RisingState {
  const base = createInitialState({
    seed: 'moment-sweep-presentation',
    startingHand: [...hand],
    drawDeck: [],
    adversaryDeck: [],
    adversaryHand: [...adversaryHand],
    spiritMoments: [],
    adversaryMoments: [],
  });
  return {
    ...base,
    board: base.board.map((slot, index) =>
      index === 2
        ? side === 'player'
          ? { ...slot, playerMomentId: momentId }
          : { ...slot, adversaryMomentId: momentId }
        : slot,
    ),
  };
}

describe('no-battle moment sweep — controller presentation (AC2)', () => {
  it('records the sweep event and plays the sweep beat when the player sweeps an adversary moment', () => {
    const harness = makeController(stateWithMoment('adversary', ADVERSARY_MOMENT.id, [CHAMPION_ID], []));

    expect(harness.controller.handleHandCardClick(0).legal).toBe(true);
    expect(harness.controller.handleBoardSlotClick(2).legal).toBe(true);

    // The moment left play to its owner's discard pile and the ally landed.
    expect(harness.state.board[2]!.adversaryMomentId).toBeUndefined();
    expect(harness.state.adversaryDiscard).toContain(ADVERSARY_MOMENT.id);
    expect(harness.state.board[2]!.player.map((member) => member.spiritId)).toContain(CHAMPION_ID);

    // The sweep is visible in the transcript and the live event feed.
    expect(harness.transcript.getTranscript().events).toContainEqual(
      expect.objectContaining({
        type: 'moment-swept',
        side: 'adversary',
        momentId: ADVERSARY_MOMENT.id,
        momentTitle: ADVERSARY_MOMENT.title,
        slotIndex: 2,
      }),
    );
    expect(harness.capture.names()).toContain('moment-swept');

    // The sweep beat flies the moment to its owner's (adversary) discard pile.
    expect(harness.animator.sweepMomentFromSlot).toHaveBeenCalledTimes(1);
    expect(harness.animator.sweepMomentFromSlot.mock.calls[0][0]).toMatchObject({
      source: { x: 200, y: 250 },
      destination: { x: 300, y: 400 },
      destroyAfter: true,
    });
    harness.capture.stop();
  });

  it('records and presents the mirror sweep when the adversary takes a player moment slot', () => {
    // Occupy every other slot with spirits the 1166-1216 adversary champion
    // cannot meet — early spirits to its left, late spirits to its right, so
    // the timeline order still admits slot 2 — making slot 2 (the moment slot)
    // its only legal placement.
    const early = ROSTER.spirits
      .filter((spirit) => spirit.dateRange.to < 1186)
      .slice(0, 2);
    const late = ROSTER.spirits
      .filter(
        (spirit) =>
          spirit.dateRange.from + 20 > 1216 && spirit.dateRange.to >= 1216,
      )
      .slice(0, 2);
    expect(early).toHaveLength(2);
    expect(late).toHaveLength(2);
    const occupy = [...early, ...late];
    const base = stateWithMoment('player', PLAYER_MOMENT.id, [], [ADVERSARY_CHAMPION_ID]);
    const slotFor: Record<number, number> = { 0: 0, 1: 1, 3: 2, 4: 3 };
    const initial: RisingState = {
      ...base,
      board: base.board.map((slot, index) => {
        const occupantIndex = slotFor[index];
        if (occupantIndex === undefined) return slot;
        const spirit = occupy[occupantIndex]!;
        return {
          ...slot,
          player: [
            {
              spiritId: spirit.id,
              eraId: spirit.eraId,
              year: spirit.dateRange.from,
            },
          ],
        };
      }),
    };
    const harness = makeController(initial);

    const result = harness.controller.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    expect(result.decision).toBe('place');

    expect(harness.state.board[2]!.playerMomentId).toBeUndefined();
    expect(harness.state.playerDiscard).toContain(PLAYER_MOMENT.id);
    expect(harness.state.board[2]!.adversary.map((member) => member.adversaryId)).toContain(
      ADVERSARY_CHAMPION_ID,
    );
    expect(harness.transcript.getTranscript().events).toContainEqual(
      expect.objectContaining({
        type: 'moment-swept',
        side: 'player',
        momentId: PLAYER_MOMENT.id,
        momentTitle: PLAYER_MOMENT.title,
        slotIndex: 2,
      }),
    );
    expect(harness.capture.names()).toContain('moment-swept');
    expect(harness.animator.sweepMomentFromSlot).toHaveBeenCalledTimes(1);
    expect(harness.animator.sweepMomentFromSlot.mock.calls[0][0]).toMatchObject({
      source: { x: 200, y: 250 },
      destination: { x: 100, y: 200 },
      destroyAfter: true,
    });
    harness.capture.stop();
  });
});
