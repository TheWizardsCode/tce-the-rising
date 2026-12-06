/**
 * 1916: The Rising — drawing a **moment** through the turn controller
 * (RISE-0MWT53JRE0080EAK).
 *
 * The draw deck is a composed stream of figure ids and moment ids
 * (RISE-0MWR1A414003RSF3), but the scene's draw controller used to resolve the
 * drawn card through the spirit roster alone. A moment is not a spirit, so the
 * resolved `spirit` was `null` and the controller returned
 * `illegalAction('The draw deck is empty.')` **before** applying the
 * already-computed next state and **without** routing the refusal through the
 * toast — a silent refusal that left the moment at the front of the deck and
 * locked the player out of drawing for the rest of the match.
 *
 * These specs pin the repaired contract:
 *
 *   - **AC1** — a moment at the deck front is drawn into the hand (same free,
 *     cap-gated semantics as a figure) and the turn settles;
 *   - **AC2** — no false "deck empty" refusal: a moment draw never reports an
 *     empty deck, and every genuine refusal is a toast, never silent;
 *   - **AC3** — the drawn moment is presented through the same deal/flip idiom
 *     (the hand lookup resolves its `hand-moment-<id>` face);
 *   - **AC4** — the `draw` event names the moment (id, title, deck index, hand
 *     size);
 *   - **AC5** — the figure draw is unchanged.
 *
 * The harness is the headless controller idiom used by `TheRisingEvents.test`:
 * a `Proxy` renderer/animator with the surfaces the draw path touches declared
 * explicitly (so the assertions spy on stable functions) and everything else
 * inert.
 *
 * @module tests/the-rising/TheRisingDrawMoment.test
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The controller imports Phaser and the shared `@ui` primitives, which cannot
// load in the Node unit project. Mock them exactly as the existing controller
// suites do: the rules, the emitter and the transcript stay real.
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
import { HAND_CAP, createInitialState, type RisingState } from '../../src/TheRisingState';
import { MOMENT_CARDS, ROSTER, findMomentById } from '../../src/TheRisingContent';
import { drawCard } from '../../src/TheRisingEconomy';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import {
  resetDrawAndPlayOverride,
  setDrawAndPlayOverride,
} from '../../src/TheRisingDrawAndPlay';
import { TheRisingRenderer, cardFaceName } from '../../src/scenes/TheRisingRenderer';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';
import { captureEvents } from './risingEventsHarness';

/** A shipped spirit-side moment — the card a player draws. */
const MOMENT = MOMENT_CARDS.find((card) => card.side === 'spirit')!;
/** A figure that stays in the deck behind the moment. */
const FIGURE = ROSTER.spirits[0]!;

// The legacy draw specs below pin the one-action turn (a draw settles the turn).
// The draw-and-play describe at the end re-enables the flag for its own specs
// (RISE-0MX1UL05E002TVSJ).
beforeAll(() => setDrawAndPlayOverride(false));
afterAll(() => resetDrawAndPlayOverride());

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
 * A headless turn controller whose draw presentation is **captured**, not
 * completed.
 *
 * `reducedMotion` is configurable so a spec can either follow the animated
 * path (face-down overlay → reveal swap) or the reduced-motion snap; the deal
 * completion callbacks are collected by `pendingCompletions` so a script fires
 * the settle itself.
 */
function makeDrawHarness(
  initial: RisingState,
  options: { readonly reducedMotion?: boolean } = {},
) {
  let current = initial;
  const pendingCompletions: Array<() => void> = [];
  const handSprite = { name: `hand-moment-${MOMENT.id}`, x: 100, y: 200 };

  const renderer = new Proxy(
    {
      setState: vi.fn(),
      refreshAll: vi.fn(),
      getLayout: () => ({
        drawDeck: { center: { x: 10, y: 20 } },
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
      adversaryHandView: {
        getBasePosition: () => ({ x: 0, y: 0 }),
        getSprites: () => [],
      },
      adversaryFacesHidden: true,
      // Whatever the deck front is, the hand paints a sprite for it: the
      // lookup answers with the moment's hand face so the flight can run.
      findSpiritSprite: vi.fn(() => handSprite),
      createDiscardFlightGhost: () => undefined,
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

  const animator = new Proxy(
    {
      reducedMotion: options.reducedMotion ?? true,
      // Declared (not a Proxy fallback) so a spec can assert on the toast.
      rejectPlacement: vi.fn(),
      dealFromMarket: (args: { onComplete?: () => void; onReveal?: () => void }) => {
        if (args.onReveal) args.onReveal();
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

  const emitter = new GameEventEmitter();
  const capture = captureEvents(emitter);

  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    gameEvents: emitter,
  });

  return {
    controller,
    renderer,
    animator,
    capture,
    handSprite,
    pendingCompletions,
    completeDraws: (): void => {
      for (const completion of pendingCompletions.splice(0)) completion();
    },
    get current(): RisingState {
      return current;
    },
  };
}

/**
 * A state with the moment at the front of the deck and an empty hand by
 * default; `drawDeck` / `startingHand` let a spec place either kind in front.
 *
 * An explicit `startingHand` is authoritative in {@link createInitialState}, so
 * the hand must be passed as part of the deck list: the deck keeps only the
 * cards the hand did not consume.
 */
function momentFrontState(
  overrides: { readonly drawDeck?: readonly string[]; readonly startingHand?: readonly string[] } = {},
): RisingState {
  return createInitialState({
    seed: 'draw-moment',
    drawDeck: overrides.drawDeck ?? [MOMENT.id, FIGURE.id],
    startingHand: overrides.startingHand ?? [],
    // A spare keeps the adversary mobile under the immobility end condition;
    // it is never drawn here.
    adversaryDeck: ['blackshade'],
    adversaryHand: [],
  });
}

afterEach(() => {
  resetProgressionMechanicOverride();
});

describe('player draw with a moment at the deck front (AC1/AC2/AC4)', () => {
  it('draws the moment into the hand and settles the turn', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeDrawHarness(momentFrontState());

    expect(harness.controller.handleDrawCard().legal).toBe(true);

    // The moment changed hands: the deck no longer holds it, the hand does.
    expect(harness.current.hand).toEqual([MOMENT.id]);
    expect(harness.current.drawDeck).toEqual([FIGURE.id]);
    // …and it was a legal draw, not a refusal dressed as one.
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();

    // The flight is in progress and the turn has not settled yet.
    expect(harness.pendingCompletions).toHaveLength(1);
    harness.completeDraws();
    expect(harness.current.hand).toEqual([MOMENT.id]);
    // The presentation gate released: a further draw is accepted (the figure
    // behind the moment), so the settled state is not stuck "still settling".
    expect(harness.controller.handleDrawCard().legal).toBe(true);
    expect(harness.current.hand).toEqual([MOMENT.id, FIGURE.id]);
  });

  it('names the moment in the draw event — id, title, deck index and hand size', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeDrawHarness(momentFrontState());

    harness.controller.handleDrawCard();

    expect(harness.capture.names()).toEqual(['draw']);
    expect(harness.capture.ofName('draw')).toEqual([
      {
        turn: 0,
        side: 'player',
        spiritId: MOMENT.id,
        spiritName: MOMENT.title,
        memoryCost: 0,
        handSize: 1,
        deckIndex: 0,
      },
    ]);

    // Completing the flight never emits a second draw.
    harness.completeDraws();
    expect(harness.capture.ofName('draw')).toHaveLength(1);
  });

  it('never reports an empty deck for a moment draw', () => {
    const harness = makeDrawHarness(momentFrontState());

    const result = harness.controller.handleDrawCard();

    expect(result.legal).toBe(true);
    expect(result.legal ? '' : result.reason).not.toMatch(/deck is empty/i);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });

  it('keeps the moment at the deck front when the draw is refused, and explains why', () => {
    // A genuine empty deck: the reason and the toast are the only correct ones.
    const empty = makeDrawHarness(momentFrontState({ drawDeck: [] }));
    const emptyResult = empty.controller.handleDrawCard();
    expect(emptyResult.legal).toBe(false);
    if (!emptyResult.legal) {
      expect(emptyResult.reason).toBe('The draw deck is empty.');
    }
    expect(empty.animator.rejectPlacement).toHaveBeenCalledWith(null, 'The draw deck is empty.');
    expect(empty.current.drawDeck).toEqual([]);

    // The hand cap keeps its own reason (never the empty-deck copy).
    // An explicit starting hand is authoritative and is consumed from the front
    // of the explicit deck, so the five held cards lead the list and the moment
    // is the first card left in the deck.
    const capHand = ROSTER.spirits.slice(0, HAND_CAP).map((spirit) => spirit.id);
    const atCap = makeDrawHarness(
      momentFrontState({ startingHand: capHand, drawDeck: [...capHand, MOMENT.id] }),
    );
    expect(atCap.current.hand).toHaveLength(HAND_CAP);
    expect(atCap.current.drawDeck).toEqual([MOMENT.id]);
    const capResult = atCap.controller.handleDrawCard();
    expect(capResult.legal).toBe(false);
    if (!capResult.legal) {
      expect(capResult.reason).toMatch(new RegExp(`cap of ${HAND_CAP}`));
      expect(capResult.reason).not.toBe('The draw deck is empty.');
    }
    expect(atCap.animator.rejectPlacement).toHaveBeenCalledTimes(1);
    const [target, reason] = atCap.animator.rejectPlacement.mock.calls[0]!;
    expect(target).toBeNull();
    expect(reason).toMatch(new RegExp(`cap of ${HAND_CAP}`));
    // Nothing moved: the moment is still on the deck.
    expect(atCap.current.drawDeck).toEqual([MOMENT.id]);
    expect(atCap.capture.ofName('draw')).toHaveLength(0);
  });
});

describe('moment draw presentation (AC3)', () => {
  it('finds the moment hand face and flies it from the deck centre, then reveals it', () => {
    const harness = makeDrawHarness(momentFrontState(), { reducedMotion: false });

    harness.controller.handleDrawCard();

    // The lookup resolved the drawn card through its own id — the moment's
    // `hand-moment-<id>` face, not a figure's.
    expect(harness.renderer.findSpiritSprite).toHaveBeenCalledWith('hand', MOMENT.id);
    // Face-down for the flight, using the same id-keyed back overlay a figure
    // uses (the overlay is keyed by card id, so a moment needs no second one).
    expect(harness.renderer.showSpiritCardBack).toHaveBeenCalledWith(
      harness.handSprite,
      MOMENT.id,
    );
    // …and revealed in place at the flip's midpoint.
    expect(harness.renderer.showSpiritFace).toHaveBeenCalledWith(
      harness.handSprite,
      MOMENT.id,
    );
  });

  it('snaps the moment into the hand under reduced motion, with no overlay', () => {
    const harness = makeDrawHarness(momentFrontState());

    harness.controller.handleDrawCard();

    expect(harness.renderer.showSpiritCardBack).not.toHaveBeenCalled();
    expect(harness.renderer.showSpiritFace).toHaveBeenCalledWith(
      harness.handSprite,
      MOMENT.id,
    );
  });

  it('settles the state when the hand face cannot be located', () => {
    const harness = makeDrawHarness(momentFrontState());
    harness.renderer.findSpiritSprite = vi.fn(() => undefined) as never;

    expect(harness.controller.handleDrawCard().legal).toBe(true);

    // No flight to wait for: the draw settled immediately…
    expect(harness.pendingCompletions).toHaveLength(0);
    expect(harness.current.hand).toEqual([MOMENT.id]);
    // …and the presentation gate released, so the next draw is accepted.
    expect(harness.controller.handleDrawCard().legal).toBe(true);
    expect(harness.current.hand).toEqual([MOMENT.id, FIGURE.id]);
  });
});

describe('figure draws are unchanged (AC5)', () => {
  it('draws a figure at the deck front exactly as before', () => {
    setProgressionMechanicOverride('progressiveFaceOff');
    const harness = makeDrawHarness(
      momentFrontState({ drawDeck: [FIGURE.id, MOMENT.id] }),
    );

    expect(harness.controller.handleDrawCard().legal).toBe(true);

    expect(harness.current.hand).toEqual([FIGURE.id]);
    expect(harness.current.drawDeck).toEqual([MOMENT.id]);
    expect(harness.capture.ofName('draw')).toEqual([
      {
        turn: 0,
        side: 'player',
        spiritId: FIGURE.id,
        spiritName: FIGURE.name,
        memoryCost: 0,
        handSize: 1,
        deckIndex: 0,
      },
    ]);
    expect(harness.animator.rejectPlacement).not.toHaveBeenCalled();
  });
});

describe('economy DrawResult names both card kinds', () => {
  it('reports the moment id and title while the spirit stays null', () => {
    const drawn = drawCard(momentFrontState());

    expect(drawn.result.legal).toBe(true);
    expect(drawn.kind).toBe('moment');
    expect(drawn.spirit).toBeNull();
    expect(drawn.drawnId).toBe(MOMENT.id);
    expect(drawn.drawnName).toBe(findMomentById(MOMENT.id)!.title);
  });

  it('reports the figure id and name', () => {
    const drawn = drawCard(momentFrontState({ drawDeck: [FIGURE.id] }));

    expect(drawn.kind).toBe('figure');
    expect(drawn.spirit?.id).toBe(FIGURE.id);
    expect(drawn.drawnId).toBe(FIGURE.id);
    expect(drawn.drawnName).toBe(FIGURE.name);
  });

  it('reports nothing drawn when the draw is refused', () => {
    const drawn = drawCard(momentFrontState({ drawDeck: [] }));

    expect(drawn.result.legal).toBe(false);
    expect(drawn.drawnId).toBeNull();
    expect(drawn.drawnName).toBeNull();
  });
});

describe('the hand lookup resolves a moment face (AC3)', () => {
  it('names a moment’s hand face after the moment and a figure’s after the figure', () => {
    expect(cardFaceName('hand', MOMENT.id)).toBe(`hand-moment-${MOMENT.id}`);
    expect(cardFaceName('board', MOMENT.id)).toBe(`board-moment-${MOMENT.id}`);
    expect(cardFaceName('hand', FIGURE.id)).toBe(`hand-spirit-${FIGURE.id}`);
  });

  it('finds the moment’s hand sprite by its moment face name', () => {
    // A renderer instance without its Phaser constructor: the lookup only
    // reads the row's sprites, which the hairline stub supplies.
    const renderer = Object.create(TheRisingRenderer.prototype) as TheRisingRenderer;
    const sprites = [{ name: `hand-moment-${MOMENT.id}` }, { name: `hand-spirit-${FIGURE.id}` }];
    Object.defineProperty(renderer, 'handView', {
      value: { getSprites: () => sprites },
      configurable: true,
    });

    expect(renderer.findSpiritSprite('hand', MOMENT.id)?.name).toBe(
      `hand-moment-${MOMENT.id}`,
    );
    expect(renderer.findSpiritSprite('hand', FIGURE.id)?.name).toBe(
      `hand-spirit-${FIGURE.id}`,
    );
    expect(renderer.findSpiritSprite('hand', 'not-in-the-hand')).toBeUndefined();
  });
});

// ── Draw-and-play: draw then act (RISE-0MX1UL05E002TVSJ) ────────────────
//
// Under the shipped default a draw no longer ends the turn: the player may
// play or discard in the same turn, and the follow-up action settles it. A
// drawn turn is never a standalone draw (a second draw is refused).
describe('draw-and-play — draw then act (RISE-0MX1UL05E002TVSJ)', () => {
  beforeEach(() => setDrawAndPlayOverride(true));
  afterEach(() => setDrawAndPlayOverride(false));

  it('defers the settle after a draw and refuses a second draw', () => {
    const harness = makeDrawHarness(momentFrontState());

    expect(harness.controller.handleDrawCard().legal).toBe(true);
    harness.completeDraws();

    // The turn stays active in the draw-awaiting-follow-up phase.
    expect(harness.current.phase).toBe('draw');
    expect(harness.current.hand).toEqual([MOMENT.id]);

    // A draw is never a standalone turn, so a second draw is refused.
    const second = harness.controller.handleDrawCard();
    expect(second.legal).toBe(false);
    if (!second.legal) expect(second.reason).toMatch(/already drawn/i);
    expect(harness.current.hand).toEqual([MOMENT.id]);
  });

  it('settles the turn when the player discards after drawing', () => {
    const harness = makeDrawHarness(momentFrontState());
    harness.controller.handleDrawCard();
    harness.completeDraws();
    const beforeTurn = harness.current.turn;

    const result = harness.controller.dispatchHandDiscard(0);

    expect(result.legal).toBe(true);
    // The follow-up discard settled the turn: idle phase, turn advanced.
    expect(harness.current.phase).toBe('idle');
    expect(harness.current.turn).toBe(beforeTurn + 1);
    expect(harness.current.hand).toEqual([]);
  });

  it('settles the turn when the player plays a drawn figure', () => {
    const harness = makeDrawHarness(
      momentFrontState({ drawDeck: [FIGURE.id, MOMENT.id] }),
    );
    harness.controller.handleDrawCard();
    harness.completeDraws();
    const beforeTurn = harness.current.turn;

    const result = harness.controller.handleHandDrop(0, 0);

    expect(result.legal).toBe(true);
    // The placement settled the turn (empty-slot play, one round hand-off).
    expect(harness.current.phase).toBe('idle');
    expect(harness.current.turn).toBe(beforeTurn + 1);
  });
});
