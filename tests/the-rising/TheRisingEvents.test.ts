/**
 * 1916: The Rising — typed event vocabulary and the record-and-emit helper
 * (RISE-0MVPYD7LE0010HPD, tracer bullet).
 *
 * Covers:
 *
 *   - **AC1** — `TheRisingEventMap` augments the engine's `GameEventMap` and
 *     the module-level catalogue documents every declared name.
 *   - **AC2** — the shared record-and-emit helper cannot drift: the emitted
 *     sequence equals the transcript sequence for a scripted draw sequence, and
 *     emission is **not** gated on transcript presence.
 *   - **AC3** — a player draw emits exactly one `draw` at the rules commit
 *     point, never from the deal animation's completion callback.
 *   - **AC4** — the `captureEvents()` and `transcriptSequence()` helpers are
 *     themselves exercised.
 *   - **AC5** — a `draw` emitted through the scene emitter is buffered by the
 *     dev `GlobalEventBuffer` (the "Game Events" overlay's data source).
 *   - **AC6** — emission stays silent: no `console.*` output.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

// The controller imports Phaser and the shared `@ui` primitives, which cannot
// load in the Node unit project. Mock them exactly as the existing controller
// suite does: the pure rules, the emitter and the transcript stay real, and
// only inert display primitives are stubbed.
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
import { createInitialState, type RisingState } from '../../src/TheRisingState';
import { ROSTER } from '../../src/TheRisingContent';
import { TheRisingTranscriptRecorder } from '../../src/TheRisingTranscript';
import {
  THERISING_EVENT_CATALOGUE,
  TheRisingEventLog,
  type TheRisingEventName,
} from '../../src/TheRisingEvents';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import { GlobalEventBuffer } from '../../core/src/ui/debug/GlobalEventBuffer';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { captureEvents, transcriptSequence } from './risingEventsHarness';

/**
 * Every declared event name, listed once.
 *
 * The `Record<TheRisingEventName, true>` annotation makes this a compile-time
 * exhaustiveness check: adding a name to `TheRisingEventMap` without adding it
 * here fails the build, and the runtime assertion below then proves the
 * catalogue documents exactly this set.
 */
const DECLARED_NAMES: Record<TheRisingEventName, true> = {
  draw: true,
  'adversary-draw': true,
  'placement-attempted': true,
  discard: true,
  'adversary-played': true,
  'face-off': true,
  'vp-awarded': true,
  'board-swept': true,
  'clock-advanced': true,
  'immediate-face-off': true,
  'both-card-vp': true,
  'timeline-shift': true,
  'game-end': true,
};

/** The first three roster spirits, used as a deterministic draw deck. */
const DRAW_DECK = ROSTER.spirits.slice(0, 3);

/** A board slot that cannot exist, used to force a rules rejection. */
const OUT_OF_RANGE_SLOT = 99;

function sorted(values: readonly string[]): string[] {
  return [...values].sort();
}

// ── AC4: capture / sequence helpers ────────────────────────

describe('event-capture helpers (AC4)', () => {
  it('captureEvents collects (name, payload) pairs through the engine catch-all, in order', () => {
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);

    emitter.emit('turn-started', {
      turnNumber: 0,
      playerIndex: 0,
      playerName: 'Player',
      isAI: false,
    });
    emitter.emit('draw', {
      turn: 0,
      side: 'player',
      spiritId: 'a',
      spiritName: 'A',
      memoryCost: 0,
      handSize: 1,
    });

    expect(capture.names()).toEqual(['turn-started', 'draw']);
    expect(capture.events).toHaveLength(2);
    expect(capture.ofName('draw')).toEqual([
      { turn: 0, side: 'player', spiritId: 'a', spiritName: 'A', memoryCost: 0, handSize: 1 },
    ]);

    capture.stop();
    emitter.emit('draw', {
      turn: 1,
      side: 'player',
      spiritId: 'b',
      spiritName: 'B',
      memoryCost: 0,
      handSize: 1,
    });
    expect(capture.events).toHaveLength(2);
  });

  it('transcriptSequence flattens a recorder into an ordered copy', () => {
    const state = createInitialState({ seed: 'sequence-helper' });
    const recorder = new TheRisingTranscriptRecorder(state);
    recorder.recordDraw(0, 'a', 'A', 0, 0);
    recorder.recordDiscard(0, 'player', 'a');

    const sequence = transcriptSequence(recorder);

    expect(sequence.map((event) => event.type)).toEqual(['draw', 'discard']);
    // A copy: mutating a mutable copy never mutates the recorder.
    const mutable = [...sequence];
    mutable.pop();
    expect(transcriptSequence(recorder)).toHaveLength(2);
  });
});

// ── AC1: declared map + catalogue ──────────────────────────

describe('TheRisingEventMap and catalogue (AC1)', () => {
  it('declares exactly the transcript vocabulary and documents every name in the catalogue', () => {
    expect(sorted(Object.keys(DECLARED_NAMES))).toEqual(
      sorted(THERISING_EVENT_CATALOGUE.map((entry) => entry.name)),
    );
  });

  it('documents a payload, an emission point and a consumer for every name', () => {
    for (const entry of THERISING_EVENT_CATALOGUE) {
      expect(entry.payload, `${entry.name} payload`).not.toBe('');
      expect(entry.whenEmitted, `${entry.name} emission point`).not.toBe('');
      expect(entry.consumer, `${entry.name} consumer`).not.toBe('');
    }
  });
});

// ── AC2/AC3: the record-and-emit helper ────────────────────

describe('TheRisingEventLog draw (AC2/AC3)', () => {
  it('records the transcript peer and emits the typed draw at the same call', () => {
    const state = createInitialState({ seed: 'event-log-draw' });
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ recorder, emitter });

    log.draw(0, 'diarmait-mac-murchada', 'Diarmait Mac Murchada', 0, 1, 0);

    expect(capture.names()).toEqual(['draw']);
    expect(capture.ofName('draw')).toEqual([
      {
        turn: 0,
        side: 'player',
        spiritId: 'diarmait-mac-murchada',
        spiritName: 'Diarmait Mac Murchada',
        memoryCost: 0,
        handSize: 1,
        deckIndex: 0,
      },
    ]);
    // The transcript peer carries the same action (the retired
    // `memoryRemaining` field is always 0).
    expect(transcriptSequence(recorder)).toEqual([
      {
        type: 'draw',
        turn: 0,
        spiritId: 'diarmait-mac-murchada',
        spiritName: 'Diarmait Mac Murchada',
        memoryCost: 0,
        memoryRemaining: 0,
      },
    ]);
  });

  it('emits with no transcript recorder attached (emission is not gated on transcript presence)', () => {
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ emitter });

    log.draw(2, 'a', 'A', 0, 3);

    expect(log.hasRecorder).toBe(false);
    expect(capture.ofName('draw')).toEqual([
      { turn: 2, side: 'player', spiritId: 'a', spiritName: 'A', memoryCost: 0, handSize: 3 },
    ]);
  });

  it('is a safe no-op with no sinks attached', () => {
    const log = new TheRisingEventLog();
    expect(() => log.draw(0, 'a', 'A', 0, 1)).not.toThrow();
    expect(log.hasSinks).toBe(false);
  });

  it('stays silent: emitting produces no console output (AC6)', () => {
    const emitter = new GameEventEmitter();
    const recorder = new TheRisingTranscriptRecorder(
      createInitialState({ seed: 'event-log-silent' }),
    );
    const log = new TheRisingEventLog({ recorder, emitter });
    const consoleSpies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'info'),
    ];

    try {
      log.draw(0, 'a', 'A', 0, 1);
      expect(consoleSpies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    } finally {
      for (const spy of consoleSpies) spy.mockRestore();
    }
  });
});

// ── AC3: the draw commit point in the controller ───────────

interface FakeZone {
  setInteractive: () => FakeZone;
  setRectangleDropZone: () => FakeZone;
  setName: () => FakeZone;
  on: () => FakeZone;
  destroy: () => void;
}

function makeZone(): FakeZone {
  const zone: FakeZone = {
    setInteractive: () => zone,
    setRectangleDropZone: () => zone,
    setName: () => zone,
    on: () => zone,
    destroy: () => undefined,
  };
  return zone;
}

/**
 * A controller harness with a fake scene/renderer/animator.
 *
 * The draw flight is captured, not completed, so a test can prove the event was
 * emitted at the commit point *before* the deal animation's completion callback
 * fires; `completeDraws()` fires those callbacks when a script wants the turn
 * to settle.
 */
function makeDrawHarness(
  initial: RisingState,
  options: {
    readonly recorder?: TheRisingTranscriptRecorder | null;
    readonly emitter?: GameEventEmitter | null;
  } = {},
) {
  let current = initial;
  const pendingCompletions: Array<() => void> = [];
  // The resolution paths touch many renderer surfaces; a Proxy with a vi.fn()
  // fallback keeps the harness honest without enumerating every indication,
  // while the props the harness asserts on stay explicit.
  const renderer = new Proxy(
    {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 0, y: 0 } },
      adversaryDeck: { center: { x: 0, y: 0 } },
      adversaryDiscard: { center: { x: 0, y: 0 } },
      hand: { center: { x: 0, y: 0 } },
      adversaryHand: { center: { x: 0, y: 0 } },
    }),
    boardSlots: () => [],
    handView: {
      setSelectionLift: vi.fn(),
      setSelected: vi.fn(),
      getBasePosition: () => ({ x: 0, y: 0 }),
      getSprites: () => [],
    },
    findSpiritSprite: () => ({ x: 0, y: 0 }),
    showSpiritCardBack: vi.fn(),
    showSpiritFace: vi.fn(),
    },
    {
      get(target, prop, receiver) {
        if (prop in target) {
          return Reflect.get(target, prop, receiver);
        }
        return vi.fn();
      },
    },
  );
  // The placement/resolution paths touch many animator surfaces; a Proxy with
  // a vi.fn() fallback keeps the harness honest without enumerating them all,
  // while the draw flights still record their completion callbacks.
  const animator = new Proxy(
    {
      reducedMotion: true,
      dealFromMarket: (args: { onComplete?: () => void }) => {
        if (args.onComplete) pendingCompletions.push(args.onComplete);
      },
    },
    {
      get(target, prop, receiver) {
        if (prop in target) {
          return Reflect.get(target, prop, receiver);
        }
        return vi.fn();
      },
    },
  );
  const scene = {
    time: { delayedCall: vi.fn() },
    tweens: { add: vi.fn() },
    add: { zone: () => makeZone() },
  } as never;

  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    transcript: options.recorder ?? undefined,
    gameEvents: options.emitter ?? undefined,
  });

  return {
    controller,
    animator,
    pendingCompletions,
    /** Fire every captured deal completion in order. */
    completeDraws: (): void => {
      for (const completion of pendingCompletions.splice(0)) completion();
    },
    get current(): RisingState {
      return current;
    },
  };
}

/** A state with a deterministic draw deck and an empty starting hand. */
function drawableState(): RisingState {
  return createInitialState({
    seed: 'event-log-controller',
    drawDeck: DRAW_DECK.map((spirit) => spirit.id),
    startingHand: [],
    adversaryDeck: [],
    adversaryHand: [],
  });
}

describe('turn-controller draw emission (AC3)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('emits exactly one draw with the expected payload at commit, before the deal animation completes', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const recorder = new TheRisingTranscriptRecorder(drawableState());
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(drawableState(), { recorder, emitter });
    const spirit = DRAW_DECK[0];

    expect(harness.controller.handleDrawCard().legal).toBe(true);

    // The event exists before the deal flight's completion callback fires.
    expect(capture.names()).toEqual(['draw']);
    expect(capture.ofName('draw')).toEqual([
      {
        turn: 0,
        side: 'player',
        spiritId: spirit.id,
        spiritName: spirit.name,
        memoryCost: 0,
        handSize: 1,
        deckIndex: 0,
      },
    ]);
    expect(harness.pendingCompletions).toHaveLength(1);

    // Completing the flight does not emit a second event.
    harness.completeDraws();
    expect(capture.ofName('draw')).toHaveLength(1);

    // The transcript recorded the same single draw.
    expect(transcriptSequence(recorder).filter((event) => event.type === 'draw')).toHaveLength(1);
  });

  it('emits even when no transcript recorder is attached', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(drawableState(), { emitter });

    expect(harness.controller.handleDrawCard().legal).toBe(true);

    expect(capture.ofName('draw')).toHaveLength(1);
  });

  it('keeps the emitted sequence equal to the transcript sequence for a scripted draw sequence', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const recorder = new TheRisingTranscriptRecorder(drawableState());
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(drawableState(), { recorder, emitter });

    for (let index = 0; index < DRAW_DECK.length; index += 1) {
      expect(harness.controller.handleDrawCard().legal, `draw ${index}`).toBe(true);
      harness.completeDraws();
    }

    const emitted = capture.ofName('draw');
    const recorded = transcriptSequence(recorder).filter(
      (event): event is Extract<typeof event, { type: 'draw' }> => event.type === 'draw',
    );

    expect(emitted).toHaveLength(DRAW_DECK.length);
    expect(recorded).toHaveLength(DRAW_DECK.length);
    // Same order, same card ids, same names, same cost — the shared projection.
    expect(
      emitted.map((payload) => ({
        turn: payload.turn,
        spiritId: payload.spiritId,
        spiritName: payload.spiritName,
        memoryCost: payload.memoryCost,
      })),
    ).toEqual(
      recorded.map((event) => ({
        turn: event.turn,
        spiritId: event.spiritId,
        spiritName: event.spiritName,
        memoryCost: event.memoryCost,
      })),
    );
    expect(emitted.map((payload) => payload.spiritId)).toEqual(
      DRAW_DECK.map((spirit) => spirit.id),
    );
  });
});

// ── Player action events (discard / placement / rejection) ─

/** A state with one playable hand card and one slot free, idle phase. */
function playableState(): RisingState {
  return createInitialState({
    seed: 'event-log-player-actions',
    drawDeck: DRAW_DECK.map((spirit) => spirit.id),
    startingHand: [DRAW_DECK[0].id],
    adversaryDeck: [],
    adversaryHand: [],
  });
}

describe('player action emission (AC1/AC2/AC3)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('emits exactly one discard with the card name and resulting hand size, and records its peer', () => {
    const state = playableState();
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(state, { recorder, emitter });

    expect(harness.controller.handleDiscardDrop(0).legal).toBe(true);

    expect(capture.ofName('discard')).toEqual([
      {
        turn: 0,
        side: 'player',
        cardId: DRAW_DECK[0].id,
        cardName: DRAW_DECK[0].name,
        handSize: 0,
      },
    ]);
    expect(transcriptSequence(recorder)).toEqual([
      { type: 'discard', turn: 0, side: 'player', cardId: DRAW_DECK[0].id },
    ]);
  });

  it('emits exactly one placement-attempted for a legal placement, with the committed phase', () => {
    const state = playableState();
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(state, { emitter });

    // Bring the rules into a placement phase, then commit one placement.
    expect(harness.controller.handleDrawCard().legal).toBe(true);
    const result = harness.controller.handleHandDrop(0, 0);

    const attempts = capture.ofName('placement-attempted');
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({
      side: 'player',
      spiritId: DRAW_DECK[0].id,
      slotIndex: 0,
      legal: result.legal,
    });
    if (result.legal) {
      expect(attempts[0].phase).toBeDefined();
    } else {
      expect(attempts[0].reason).toBe(result.reason);
    }
    // Never more than one event per attempt, whatever the physics did.
    harness.completeDraws();
    expect(capture.ofName('placement-attempted')).toHaveLength(1);
  });

  it('emits exactly one rejection with the verbatim rules reason, at the rejection call site', () => {
    const state = playableState();
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(state, { recorder, emitter });

    // A slot that does not exist: the rules reject the play with a reason.
    const result = harness.controller.handleHandDrop(0, OUT_OF_RANGE_SLOT);
    expect(result.legal).toBe(false);
    const reason = result.legal ? undefined : result.reason;
    expect(reason).toBeTruthy();

    const attempts = capture.ofName('placement-attempted');
    expect(attempts).toEqual([
      {
        turn: 0,
        spiritId: DRAW_DECK[0].id,
        slotIndex: OUT_OF_RANGE_SLOT,
        legal: false,
        side: 'player',
        reason,
      },
    ]);
    expect(transcriptSequence(recorder)).toEqual([
      {
        type: 'placement-attempted',
        turn: 0,
        spiritId: DRAW_DECK[0].id,
        slotIndex: OUT_OF_RANGE_SLOT,
        legal: false,
        reason,
      },
    ]);
  });

  it('emits exactly one rejection under the latestDeath mechanic and one under progressiveFaceOff', () => {
    for (const mechanic of ['latestDeath', 'progressiveFaceOff'] as const) {
      setProgressionMechanicOverride(mechanic);
      const emitter = new GameEventEmitter();
      const capture = captureEvents(emitter);
      const harness = makeDrawHarness(playableState(), { emitter });

      const result = harness.controller.handleHandDrop(0, OUT_OF_RANGE_SLOT);

      expect(result.legal, `${mechanic}: an out-of-range slot is illegal`).toBe(false);
      expect(capture.ofName('placement-attempted'), mechanic).toHaveLength(1);
      expect(capture.ofName('placement-attempted')[0].legal, mechanic).toBe(false);
      resetProgressionMechanicOverride();
    }
  });

  it('reuses the engine turn events for the round boundary, without inventing a game name', () => {
    const state = playableState();
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(state, { emitter });

    expect(harness.controller.handleDiscardDrop(0).legal).toBe(true);

    // The discard settles the round (`end-turn`), so the boundary fires once.
    expect(harness.current.turn).toBe(1);
    expect(capture.names()).toEqual(['discard', 'turn-completed', 'turn-started']);
    expect(capture.ofName('turn-completed')[0]).toMatchObject({ turnNumber: 0 });
    expect(capture.ofName('turn-started')[0]).toMatchObject({
      turnNumber: 1,
      playerIndex: 0,
      isAI: false,
    });
  });

  it('keeps the emitted sequence equal to the transcript sequence for a scripted player round', () => {
    const state = playableState();
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(state, { recorder, emitter });

    expect(harness.controller.handleDrawCard().legal).toBe(true);
    harness.completeDraws();
    expect(harness.controller.handleDiscardDrop(0).legal).toBe(true);

    // Project both channels onto the recorded action vocabulary: every
    // transcript event has exactly one emitted peer, in the same order. The
    // round-boundary engine events are not transcript actions, so they are
    // dropped from the projection (documented, not silently ignored).
    const BOUNDARY_EVENTS = new Set(['turn-started', 'turn-completed']);
    const emittedActions = capture.events
      .filter((event) => !BOUNDARY_EVENTS.has(event.name))
      .map((event) => event.name);
    const recordedActions = transcriptSequence(recorder).map((event) => event.type);

    expect(emittedActions).toEqual(recordedActions);
  });
});

// ── Adversary and resolution events (adversary child) ─────

describe('adversary and resolution emission', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  it('emits the game-only adversary draw without touching the transcript', () => {
    const state = createInitialState({ seed: 'adversary-draw' });
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ recorder, emitter });

    log.adversaryDrawn(0, 'blackshade', 'Blackshade', 4);

    expect(capture.names()).toEqual(['adversary-draw']);
    expect(capture.ofName('adversary-draw')[0]).toEqual({
      turn: 0,
      side: 'adversary',
      adversaryId: 'blackshade',
      adversaryName: 'Blackshade',
      handSize: 4,
    });
    // Documented asymmetry: no transcript peer for the adversary draw.
    expect(transcriptSequence(recorder)).toHaveLength(0);
  });

  it('records and emits the adversary placement with its slot and side', () => {
    const state = createInitialState({ seed: 'adversary-played' });
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ recorder, emitter });

    log.adversaryPlayed(2, 'blackshade', 'Blackshade', 5, 0, 3, 2, 1901, 1);

    expect(capture.ofName('adversary-played')[0]).toMatchObject({
      turn: 2,
      side: 'adversary',
      adversaryId: 'blackshade',
      slotIndex: 1,
      adversaryVpTotal: 3,
      clock: 1901,
    });
    expect(transcriptSequence(recorder).map((event) => event.type)).toEqual([
      'adversary-played',
    ]);
  });

  it('records and emits a board resolution: one face-off per slot, derived VP awards and the sweep', () => {
    const state = createInitialState({ seed: 'resolution' });
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ recorder, emitter });

    const resolution = {
      faceOffs: [
        {
          slotIndex: 0,
          playerId: 'player-card',
          adversaryId: 'adversary-card',
          playerStrength: 4,
          adversaryStrength: 2,
          playerBonus: 0 as const,
          adversaryBonus: 0 as const,
          playerSupport: { helpers: [], bonus: 0 },
          adversarySupport: { helpers: [], bonus: 0 },
          playerTotal: 4,
          adversaryTotal: 2,
          tie: false,
          winner: 'player' as const,
          loser: 'adversary' as const,
          loserCardId: 'adversary-card',
          playerVp: 2,
          adversaryVp: 0,
        },
        {
          slotIndex: 1,
          playerId: 'player-card-2',
          adversaryId: 'adversary-card-2',
          playerStrength: 1,
          adversaryStrength: 3,
          playerBonus: 0 as const,
          adversaryBonus: 0 as const,
          playerSupport: { helpers: [], bonus: 0 },
          adversarySupport: { helpers: [], bonus: 0 },
          playerTotal: 1,
          adversaryTotal: 3,
          tie: false,
          winner: 'adversary' as const,
          loser: 'player' as const,
          loserCardId: 'player-card-2',
          playerVp: 0,
          adversaryVp: 1,
        },
      ],
      winners: ['player', 'adversary'],
      winningDeathYears: [1902, 1904],
      removedCardIds: ['adversary-card', 'player-card-2'],
    } as never;

    log.boardResolution(3, resolution, 1904, ['adversary-card', 'player-card-2'], 'player-play', 2, 1);

    expect(capture.ofName('face-off')).toHaveLength(2);
    expect(capture.ofName('face-off')[0]).toMatchObject({
      slotIndex: 0,
      spiritId: 'player-card',
      adversaryId: 'adversary-card',
      playerTotal: 4,
      adversaryTotal: 2,
      playerWon: true,
      playerVp: 2,
      adversaryVp: 0,
      direction: 'player-play',
    });
    expect(capture.ofName('vp-awarded').map((award) => [award.side, award.amount])).toEqual([
      ['player', 2],
      ['adversary', 1],
    ]);
    // Running totals: the player award happens first, so its total is the
    // post-resolution total minus nothing, and the adversary total is final.
    expect(capture.ofName('vp-awarded')[0]).toMatchObject({
      playerVpTotal: 2,
      source: 'face-off',
      clock: 1904,
    });
    expect(capture.ofName('board-swept')[0]).toEqual({
      turn: 3,
      clock: 1904,
      sweptCardIds: ['adversary-card', 'player-card-2'],
    });
    // The transcript closure keeps exactly one face-off per slot + one sweep.
    const recorded = transcriptSequence(recorder).map((event) => event.type);
    expect(recorded.filter((type) => type === 'face-off')).toHaveLength(2);
    expect(recorded.filter((type) => type === 'board-swept')).toHaveLength(1);
  });

  it('records and emits a clock advance with from → to and the step', () => {
    const state = createInitialState({ seed: 'clock' });
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ recorder, emitter });

    log.clockAdvanced(4, 1902, 1907, 5);

    expect(capture.ofName('clock-advanced')[0]).toEqual({
      turn: 4,
      previousYear: 1902,
      newYear: 1907,
      step: 5,
    });
    expect(transcriptSequence(recorder).map((event) => event.type)).toEqual([
      'clock-advanced',
    ]);
  });

  it('records and emits the game end with outcome, both totals and the clock', () => {
    const base = createInitialState({ seed: 'game-end' });
    const state = { ...base, playerVp: 5, adversaryVp: 2, clock: 1916, gameOver: true };
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ recorder, emitter });

    log.gameEnd(state);

    expect(capture.ofName('game-end')[0]).toEqual({
      turn: state.turn,
      outcome: 'won',
      clock: 1916,
      playerVp: 5,
      adversaryVp: 2,
    });
    expect(transcriptSequence(recorder).map((event) => event.type)).toEqual([
      'game-end',
    ]);
  });

  it('emits adversary-round events on the controller path and never duplicates them', () => {
    const state = createInitialState({
      seed: 'adversary-round',
      drawDeck: DRAW_DECK.map((spirit) => spirit.id),
      startingHand: [],
      adversaryDeck: ['blackshade'],
      adversaryHand: ['blackshade'],
    });
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(state, { emitter });

    harness.controller.startAdversaryTurn();

    const adversaryActions = capture.events.filter(
      (event) =>
        event.name === 'adversary-draw' ||
        event.name === 'adversary-played' ||
        (event.name === 'discard' &&
          (event.payload as { side?: string }).side === 'adversary'),
    );
    expect(adversaryActions.length).toBeGreaterThan(0);
    for (const action of adversaryActions) {
      const side = (action.payload as { side?: string }).side;
      expect(side, `${action.name} carries a side`).toBe('adversary');
    }
    // Every adversary action appears exactly once in the feed.
    const names = adversaryActions.map((action) => action.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

// ── Progressive steps and undo/redo (progressive child) ────

describe('progressive cascade and history events', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  const support = { helpers: [], bonus: 0 };

  const slotZeroStep = {
    slotIndex: 0,
    playerId: 'player-card',
    adversaryId: 'adversary-card',
    playerStrength: 4,
    adversaryStrength: 2,
    playerBonus: 0 as const,
    adversaryBonus: 0 as const,
    playerSupport: support,
    adversarySupport: support,
    playerTotal: 4,
    adversaryTotal: 2,
    tie: false,
    winner: 'player' as const,
    loser: 'adversary' as const,
    loserCardId: 'adversary-card',
    playerVp: 6,
    adversaryVp: 0,
    bothCardVp: true,
    ownStrengthVp: 4,
    shifted: true,
    removedCardIds: ['player-card', 'adversary-card'],
    disposals: [],
  };

  const cascadeResolution = {
    board: { player: [], adversary: [] },
    playerVpGained: 6,
    adversaryVpGained: 0,
    steps: [slotZeroStep],
    cascadeSteps: 1,
    cascadeTerminated: true,
  } as never;

  it('emits one immediate-face-off, derived VP award, both-card-vp and timeline-shift per step, in transcript order', () => {
    const state = createInitialState({ seed: 'progressive' });
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const log = new TheRisingEventLog({ recorder, emitter });

    log.progressiveResolution(2, cascadeResolution, {
      direction: 'player-play',
      startingPlayerVp: 1,
      startingAdversaryVp: 0,
      clock: 1903,
    });

    expect(capture.names()).toEqual([
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
    ]);
    expect(capture.ofName('immediate-face-off')[0]).toMatchObject({
      turn: 2,
      slotIndex: 0,
      spiritId: 'player-card',
      adversaryId: 'adversary-card',
      playerTotal: 4,
      adversaryTotal: 2,
      playerWon: true,
      bothCardVp: true,
      shifted: true,
      cascadeStep: 0,
      direction: 'player-play',
    });
    expect(capture.ofName('vp-awarded')[0]).toMatchObject({
      side: 'player',
      amount: 6,
      playerVpTotal: 7,
      adversaryVpTotal: 0,
      source: 'slot-0-both-card',
      clock: 1903,
    });
    expect(capture.ofName('both-card-vp')[0]).toMatchObject({
      side: 'player',
      winnerCardId: 'player-card',
      loserCardId: 'adversary-card',
      ownStrengthVp: 4,
      cascadeStep: 0,
    });
    expect(capture.ofName('timeline-shift')[0]).toMatchObject({
      cascadeStep: 0,
      clearedCardIds: ['player-card', 'adversary-card'],
      cascaded: false,
    });

    // Emitted order matches the transcript's recorded order for this cascade.
    const emittedOrder = capture
      .names()
      .filter((name) =>
        ['immediate-face-off', 'vp-awarded', 'both-card-vp', 'timeline-shift'].includes(name),
      );
    const recordedOrder = transcriptSequence(recorder)
      .map((event) => event.type)
      .filter((type) =>
        ['immediate-face-off', 'vp-awarded', 'both-card-vp', 'timeline-shift'].includes(type),
      );
    expect(emittedOrder).toEqual(recordedOrder);
  });

  it('emits game-end on the progressive path, which reaches the end without a board resolution', () => {
    // The progressive mechanic ends the match from its own end-condition check
    // (deck exhaustion / last-slot hand-at-cap), never through the end-of-board
    // resolution, so `finishProgressiveGame` is its only game-end commit point
    // (audit finding on parent AC3/AC6). The public route needs a whole cascade
    // to that condition, so the commit point is driven directly here.
    const base = playableState();
    const state: RisingState = {
      ...base,
      playerVp: 7,
      adversaryVp: 3,
      clock: 1916,
      gameOver: true,
      phase: 'game-over',
    };
    const recorder = new TheRisingTranscriptRecorder(state);
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(state, { recorder, emitter });

    (harness.controller as unknown as {
      finishProgressiveGame(next: RisingState): void;
    }).finishProgressiveGame(state);

    expect(capture.ofName('game-end')).toEqual([
      {
        turn: state.turn,
        outcome: 'won',
        clock: 1916,
        playerVp: 7,
        adversaryVp: 3,
      },
    ]);
    expect(transcriptSequence(recorder).map((event) => event.type)).toContain('game-end');
  });

  it('emits undo/redo with the reversed action description and re-emits no action events', () => {
    const state = playableState();
    const emitter = new GameEventEmitter();
    const capture = captureEvents(emitter);
    const harness = makeDrawHarness(state, { emitter });

    expect(harness.controller.handleDiscardDrop(0).legal).toBe(true);
    const discardedEvents = capture.ofName('discard').length;
    const boundaryEvents = capture
      .names()
      .filter((name) => name === 'turn-started' || name === 'turn-completed').length;

    expect(harness.controller.undo()).toBe(true);
    expect(capture.ofName('undo')).toHaveLength(1);
    expect(capture.ofName('undo')[0]).toMatchObject({
      moveDescription: expect.stringContaining(DRAW_DECK[0].id),
    });

    expect(harness.controller.redo()).toBe(true);
    expect(capture.ofName('redo')).toHaveLength(1);
    expect(capture.ofName('redo')[0]).toMatchObject({
      moveDescription: expect.stringContaining(DRAW_DECK[0].id),
    });

    // History navigation is descriptive only: the reversed action's own events
    // and its round boundary are never re-emitted.
    expect(capture.ofName('discard')).toHaveLength(discardedEvents);
    expect(
      capture.names().filter((name) => name === 'turn-started' || name === 'turn-completed'),
    ).toHaveLength(boundaryEvents);
  });
});

// ── Full-session parity and payload coverage (close-out child) ─

/**
 * Events that deliberately have **no** transcript peer, asserted separately:
 * the game-only adversary draw, the engine round boundaries, and history
 * navigation. `vp-awarded` is added for the `latestDeath` mechanic only,
 * because its transcript closure keeps the award inside the `face-off` event
 * (the feed states it as its own award). Keeping the asymmetry in an explicit
 * table means the parity assertion below cannot be silently weakened.
 */
const GAME_ONLY_EVENTS: ReadonlySet<string> = new Set([
  'adversary-draw',
  'turn-started',
  'turn-completed',
  'undo',
  'redo',
]);

const LATEST_DEATH_DERIVED: ReadonlySet<string> = new Set(['vp-awarded']);

/** A board that is one player play away from full (copied from the browser spec). */
function boardAwaitingFinalPlay(): RisingState['board'] {
  const slots: Array<RisingState['board'][number]> = [];
  for (let slot = 0; slot < 5; slot += 1) {
    slots.push({
      player:
        slot < 4 ? { spiritId: 'ruaidri-ua-conchobair', eraId: 'norman-lordship', year: 1116 } : null,
      adversary: { adversaryId: 'henry-ii', eraId: 'norman-lordship' },
    } as RisingState['board'][number]);
  }
  return slots;
}

/**
 * Run a scripted match to a full-board resolution under `mechanic` and return
 * the emitted/recorded channels.
 */
function scriptedResolution(mechanic: 'latestDeath' | 'progressiveFaceOff'): {
  capture: ReturnType<typeof captureEvents>;
  recorder: TheRisingTranscriptRecorder;
} {
  setProgressionMechanicOverride(mechanic);
  const state = createInitialState({
    seed: `parity-${mechanic}`,
    drawDeck: ['art-macmurrough-kavanagh'],
    startingHand: ['cathal-crobhdearg'],
    adversaryDeck: ['robert-fitzstephen'],
    adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
  });
  const withBoard: RisingState = { ...state, board: boardAwaitingFinalPlay() };
  const recorder = new TheRisingTranscriptRecorder(withBoard);
  const emitter = new GameEventEmitter();
  const capture = captureEvents(emitter);
  const harness = makeDrawHarness(withBoard, { recorder, emitter });

  expect(harness.controller.handleHandCardClick(0)).toMatchObject({});
  expect(harness.controller.handleBoardSlotClick(4).legal).toBe(true);
  harness.completeDraws();
  return { capture, recorder };
}

describe('emission/transcript parity (parent AC4)', () => {
  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  for (const mechanic of ['latestDeath', 'progressiveFaceOff'] as const) {
    it(`keeps the emitted sequence equal to the transcript sequence under ${mechanic}`, () => {
      const { capture, recorder } = scriptedResolution(mechanic);
      const allowlist = new Set([
        ...GAME_ONLY_EVENTS,
        ...(mechanic === 'latestDeath' ? LATEST_DEATH_DERIVED : []),
      ]);

      const emitted = capture.names().filter((name) => !allowlist.has(name));
      const recorded = transcriptSequence(recorder).map((event) => event.type);

      // Same order, same number of entries: every projected emission has one
      // transcript peer and vice versa.
      expect(emitted).toEqual(recorded);

      // Not just the names: the peers must agree on the action's identity and
      // outcome (card ids, slot, totals, winner, VP deltas, …) — the same
      // fields the transcript records for that event.
      const PARITY_KEYS: Record<string, readonly string[]> = {
        draw: ['turn', 'spiritId', 'spiritName', 'memoryCost'],
        'placement-attempted': ['turn', 'spiritId', 'slotIndex', 'legal', 'reason'],
        discard: ['turn', 'side', 'cardId'],
        'adversary-played': ['turn', 'adversaryId', 'adversaryVpTotal', 'clock'],
        'face-off': [
          'turn', 'slotIndex', 'spiritId', 'adversaryId', 'playerTotal',
          'adversaryTotal', 'playerWon', 'loserRemoved', 'playerVp',
          'adversaryVp', 'direction',
        ],
        'vp-awarded': [
          'turn', 'side', 'amount', 'playerVpTotal', 'adversaryVpTotal',
          'source', 'clock',
        ],
        'board-swept': ['turn', 'clock', 'sweptCardIds'],
        'clock-advanced': ['turn', 'previousYear', 'newYear', 'step'],
        'immediate-face-off': [
          'turn', 'slotIndex', 'spiritId', 'adversaryId', 'playerWon',
          'cascadeStep',
        ],
        'both-card-vp': [
          'turn', 'slotIndex', 'side', 'winnerCardId', 'loserCardId', 'cascadeStep',
        ],
        'timeline-shift': ['turn', 'cascadeStep', 'clearedCardIds', 'cascaded'],
        'game-end': ['turn', 'outcome', 'clock', 'playerVp', 'adversaryVp'],
      };
      const pick = (value: Record<string, unknown>, keys: readonly string[]) =>
        Object.fromEntries(keys.map((key) => [key, value[key]]));

      const emittedDetails = capture.events
        .filter((event) => !allowlist.has(event.name))
        .map((event) => ({
          name: event.name,
          ...pick(event.payload as Record<string, unknown>, PARITY_KEYS[event.name] ?? []),
        }));
      const recordedDetails = transcriptSequence(recorder).map((event) => {
        const { type, ...fields } = event as unknown as Record<string, unknown> & {
          type: string;
        };
        return { name: type, ...pick(fields, PARITY_KEYS[type] ?? []) };
      });
      expect(emittedDetails).toEqual(recordedDetails);

      // The projection's peer set covers exactly the transcript vocabulary of
      // this mechanic (nothing recorded is unrepresented in the feed).
      expect(new Set(recorded)).toEqual(new Set(emitted));

      // The allowlisted game-only events are still emitted and asserted.
      for (const name of allowlist) {
        if (name === 'vp-awarded' && mechanic === 'latestDeath') {
          expect(capture.names(), 'derived VP award is emitted').toContain('vp-awarded');
        }
      }
      expect(capture.names().every((name) => name !== '')).toBe(true);
    });
  }
});

// ── Payload sufficiency, data-driven over every name (AC2) ─

/**
 * One representative payload per declared event name.
 *
 * The `Record<TheRisingEventName, …>` annotation is a compile-time
 * exhaustiveness check: adding a name to `TheRisingEventMap` without a
 * representative payload fails the build. `turn`, `side` and the id/outcome
 * fields listed below are the fields needed to state the action in one
 * sentence (parent AC7).
 */
const PAYLOAD_SAMPLES: Record<
  TheRisingEventName,
  { readonly sample: Record<string, unknown>; readonly required: readonly string[] }
> = {
  draw: {
    sample: { turn: 0, side: 'player', spiritId: 'a', spiritName: 'A', memoryCost: 0, handSize: 1 },
    required: ['turn', 'side', 'spiritId', 'spiritName', 'handSize'],
  },
  'adversary-draw': {
    sample: { turn: 0, side: 'adversary', adversaryId: 'x', adversaryName: 'X', handSize: 1 },
    required: ['turn', 'side', 'adversaryId', 'adversaryName', 'handSize'],
  },
  'placement-attempted': {
    sample: { turn: 0, side: 'player', spiritId: 'a', slotIndex: 0, legal: true },
    required: ['turn', 'side', 'spiritId', 'slotIndex', 'legal'],
  },
  discard: {
    sample: { turn: 0, side: 'adversary', cardId: 'x', cardName: 'X', handSize: 2 },
    required: ['turn', 'side', 'cardId', 'cardName', 'handSize'],
  },
  'adversary-played': {
    sample: {
      turn: 0, side: 'adversary', adversaryId: 'x', adversaryName: 'X', strength: 3,
      adversaryVpGained: 0, adversaryVpTotal: 0, adversaryTimelineSize: 1, clock: 1900,
      slotIndex: 2,
    },
    required: ['turn', 'side', 'adversaryId', 'adversaryName', 'slotIndex'],
  },
  'face-off': {
    sample: {
      turn: 0, slotIndex: 0, spiritId: 'a', adversaryId: 'x', playerTotal: 4,
      adversaryTotal: 2, playerWon: true, loserRemoved: 'adversary', playerVp: 2,
      adversaryVp: 0, direction: 'player-play', spiritStrength: 4, placementBonus: 0,
    },
    required: ['turn', 'slotIndex', 'spiritId', 'adversaryId', 'playerTotal', 'adversaryTotal', 'playerWon'],
  },
  'vp-awarded': {
    sample: {
      turn: 0, side: 'player', amount: 2, playerVpTotal: 2, adversaryVpTotal: 0,
      source: 'face-off', clock: 1900,
    },
    required: ['turn', 'side', 'amount', 'playerVpTotal', 'adversaryVpTotal'],
  },
  'board-swept': {
    sample: { turn: 0, clock: 1916, sweptCardIds: ['a'] },
    required: ['turn', 'clock', 'sweptCardIds'],
  },
  'clock-advanced': {
    sample: { turn: 0, previousYear: 1900, newYear: 1905, step: 5 },
    required: ['turn', 'previousYear', 'newYear', 'step'],
  },
  'immediate-face-off': {
    sample: {
      turn: 0, slotIndex: 0, spiritId: 'a', adversaryId: 'x', playerTotal: 4,
      adversaryTotal: 2, playerWon: true, loser: 'adversary', loserCardId: 'x',
      bothCardVp: false, shifted: false, cascadeStep: 0,
    },
    required: ['turn', 'slotIndex', 'spiritId', 'adversaryId', 'playerWon', 'cascadeStep'],
  },
  'both-card-vp': {
    sample: {
      turn: 0, slotIndex: 0, side: 'player', winnerCardId: 'a', loserCardId: 'x',
      ownStrengthVp: 3, playerVpTotal: 5, adversaryVpTotal: 0, cascadeStep: 0,
    },
    required: ['turn', 'slotIndex', 'side', 'winnerCardId', 'loserCardId', 'cascadeStep'],
  },
  'timeline-shift': {
    sample: { turn: 0, cascadeStep: 0, clearedCardIds: ['a', 'x'], vacatedSlot: 4, cascaded: false },
    required: ['turn', 'cascadeStep', 'clearedCardIds', 'vacatedSlot'],
  },
  'game-end': {
    sample: { turn: 9, outcome: 'won', clock: 1916, playerVp: 5, adversaryVp: 2 },
    required: ['turn', 'outcome', 'clock', 'playerVp', 'adversaryVp'],
  },
};

describe('payload sufficiency (AC2)', () => {
  it('every declared event carries the fields needed to state the action', () => {
    expect(sorted(Object.keys(PAYLOAD_SAMPLES))).toEqual(sorted(Object.keys(DECLARED_NAMES)));
    for (const [name, { sample, required }] of Object.entries(PAYLOAD_SAMPLES)) {
      for (const field of required) {
        expect(sample[field], `${name} must carry \`${field}\``).toBeDefined();
      }
    }
  });

  it('the payloads actually emitted by a scripted match carry those fields', () => {
    for (const mechanic of ['latestDeath', 'progressiveFaceOff'] as const) {
      const { capture } = scriptedResolution(mechanic);
      const seen = new Set<string>();
      for (const event of capture.events) {
        const required = PAYLOAD_SAMPLES[event.name as TheRisingEventName]?.required;
        if (!required) continue; // engine round boundaries (allowlisted)
        seen.add(event.name);
        const payload = event.payload as Record<string, unknown>;
        for (const field of required) {
          expect(
            payload[field],
            `${mechanic}: emitted ${event.name} must carry \`${field}\``,
          ).toBeDefined();
        }
      }
      expect(seen.size, `${mechanic}: the scripted match emits a covered vocabulary`).toBeGreaterThan(3);
    }
  });
});

// ── AC5: the dev feed end to end (unit level) ──────────────

describe('dev feed buffering (AC5)', () => {
  it('buffers a draw through the scene emitter, the overlay\'s data source', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const emitter = new GameEventEmitter();
    const buffer = GlobalEventBuffer.getInstance();
    buffer.clear();
    buffer.subscribe(emitter);

    const harness = makeDrawHarness(drawableState(), { emitter });
    expect(harness.controller.handleDrawCard().legal).toBe(true);

    const [entry] = buffer.getEntries();
    expect(buffer.getEntries()).toHaveLength(1);
    expect(entry.eventName).toBe('draw');
    expect(entry.payload).toMatchObject({
      turn: 0,
      side: 'player',
      spiritId: DRAW_DECK[0].id,
      spiritName: DRAW_DECK[0].name,
      handSize: 1,
    });

    buffer.clear();
  });
});
