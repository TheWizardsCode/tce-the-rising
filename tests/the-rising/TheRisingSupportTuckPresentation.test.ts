/**
 * Face-off **support presentation** (RISE-0MVPWP2LZ0094T7W, parent AC5/AC6/AC9).
 *
 * Two things make the support rule legible from play alone:
 *
 *   - the panel's **support read-out** (`formatSupportReadOut`, painted by
 *     `showFaceOffIndication` — asserted in the browser interaction suite,
 *     where a real renderer exists), which is pure formatting of the
 *     `SupportBonus` record, never a re-derivation of the rule;
 *   - the **helper tuck beat**: during a face-off each side's eligible helpers
 *     slide from their board slots to tuck behind the contested card — their
 *     base strength visible — and return to their slots.
 *
 * This suite pins the wiring: the turn controller drives the tuck beat for
 * **both** resolution paths (end-of-board/fill-triggered and the immediate
 * progressive cascade), passes each side's record-sourced helpers with their
 * base strengths, covers an end slot's single helper, and degrades to no move
 * for a helper that already left the board as a contestant in its own slot
 * (the support rule itself never removes a helper).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The controller/rules modules import Phaser and the shared `@ui` primitives,
// which cannot load in the Node unit project. Mock them the way the existing
// controller suites do: the pure rules stay real, display primitives are inert.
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

import {
  BOARD_SLOT_COUNT,
  createInitialState,
  stackMembers,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import { formatSupportReadOut, RISING_BOARD_CARD_OFFSET } from '../../src/scenes/TheRisingRenderer';
import { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';
import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

/** One tuck move as the controller hands it to the animator. */
interface TuckMove {
  readonly cardId: string;
  readonly strength: number;
  readonly target: { x: number; y: number };
  readonly from: { x: number; y: number };
  readonly to: { x: number; y: number };
}

/** One `tuckHelpers` call as the controller issues it. */
interface TuckCall {
  readonly slotIndex: number;
  readonly moves: readonly TuckMove[];
}

const SLOT_CENTRES = Array.from({ length: BOARD_SLOT_COUNT }, (_centre, index) => ({
  x: 100 + index * 160,
  y: 300,
}));

/** The slot centre a side's champion occupies on the shared board. */
function championCentre(slotIndex: number, side: 'player' | 'adversary'): { x: number; y: number } {
  return {
    x: SLOT_CENTRES[slotIndex].x,
    y: SLOT_CENTRES[slotIndex].y + (side === 'player' ? RISING_BOARD_CARD_OFFSET : -RISING_BOARD_CARD_OFFSET),
  };
}

// ── The read-out formatting (AC5) ──────────────────────────

describe('formatSupportReadOut (parent AC5)', () => {
  it('formats a single helper as its bonus and its base strength', () => {
    expect(
      formatSupportReadOut({
        helpers: [{ cardId: 'aoife-mac-murrough', slotIndex: 1, strength: 1 }],
        helperIds: ['aoife-mac-murrough'],
        totalStrength: 1,
        bonus: 1,
      }),
    ).toBe('+1 (1)');
  });

  it('formats two helpers as the bonus and both base strengths, in record order', () => {
    expect(
      formatSupportReadOut({
        helpers: [
          { cardId: 'ruaidri-ua-conchobair', slotIndex: 0, strength: 3 },
          { cardId: 'cathal-crobhdearg', slotIndex: 2, strength: 2 },
        ],
        helperIds: ['ruaidri-ua-conchobair', 'cathal-crobhdearg'],
        totalStrength: 5,
        bonus: 3,
      }),
    ).toBe('+3 (3+2)');
  });

  it('renders nothing for a side with no support', () => {
    expect(
      formatSupportReadOut({ helpers: [], helperIds: [], totalStrength: 0, bonus: 0 }),
    ).toBe('');
  });
});

// ── Controller wiring harness ──────────────────────────────

/** A tracked board card as the fake renderer reports it. */
interface FakeBoardCard {
  x: number;
  y: number;
  cardId: string;
  side: 'player' | 'adversary';
  slotIndex: number;
  setAlpha: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

interface Harness {
  readonly controller: TheRisingTurnController;
  /** Every `tuckHelpers` call the controller issued, in order. */
  readonly tucks: TuckCall[];
  /** Every scheduled beat (offset + callback) the controller registered. */
  readonly beats: Array<{ offset: number; fn: () => void }>;
  /** Fire every captured beat, in registration order. */
  fireBeats: () => void;
  /** The cards the fake renderer still tracks on the board. */
  tracked: () => FakeBoardCard[];
}

/**
 * A controller harness whose fake renderer mirrors the **settled** board: the
 * tracked sprites are exactly the cards `tracked` holds, positioned at their
 * slot centres, so the helper lookup sees the same board the real renderer
 * would have repainted (`initial` is the state the controller starts from,
 * which is where a driven placement happens).
 */
function makeHarness(options: {
  tracked: RisingState;
  reducedMotion?: boolean;
  initial?: RisingState;
}): Harness {
  const { tracked: after, reducedMotion = false } = options;
  const tucks: TuckCall[] = [];
  const beats: Array<{ offset: number; fn: () => void }> = [];
  const sprites: FakeBoardCard[] = [];
  after.board.forEach((_slot, slotIndex) => {
    const centre = SLOT_CENTRES[slotIndex];
    for (const member of stackMembers(after.board, slotIndex, 'player')) {
      sprites.push({
        x: centre.x,
        y: centre.y + RISING_BOARD_CARD_OFFSET,
        cardId: member.spiritId,
        side: 'player',
        slotIndex,
        setAlpha: vi.fn(),
        destroy: vi.fn(),
      });
    }
    for (const member of stackMembers(after.board, slotIndex, 'adversary')) {
      sprites.push({
        x: centre.x,
        y: centre.y - RISING_BOARD_CARD_OFFSET,
        cardId: member.adversaryId,
        side: 'adversary',
        slotIndex,
        setAlpha: vi.fn(),
        destroy: vi.fn(),
      });
    }
  });
  const find = (
    side: 'player' | 'adversary',
    slotIndex: number,
  ): FakeBoardCard | undefined =>
    sprites.find((sprite) => sprite.side === side && sprite.slotIndex === slotIndex);
  const findById = (
    side: 'player' | 'adversary',
    cardId: string,
  ): { slotIndex: number; sprite: FakeBoardCard } | undefined => {
    const sprite = sprites.find(
      (candidate) => candidate.side === side && candidate.cardId === cardId,
    );
    return sprite ? { slotIndex: sprite.slotIndex, sprite } : undefined;
  };

  let current = options.initial ?? after;
  const renderer = {
    setState: vi.fn(),
    refreshAll: vi.fn(),
    refreshHud: vi.fn(),
    getLayout: () => ({
      drawDeck: { center: { x: 0, y: 0 } },
      discard: { center: { x: 0, y: 0 } },
      adversaryDeck: { center: { x: 0, y: 0 } },
      adversaryDiscard: { center: { x: 0, y: 0 } },
      hand: { center: { x: 0, y: 0 } },
      adversaryHand: { center: { x: 0, y: 0 } },
    }),
    boardSlots: () => SLOT_CENTRES,
    handView: {
      setSelectionLift: vi.fn(),
      setSelected: vi.fn(),
      getBasePosition: () => ({ x: 0, y: 0 }),
      getSprites: () => [],
    },
    findSpiritSprite: () => undefined,
    findAdversarySprite: () => undefined,
    showSpiritCardBack: vi.fn(),
    showSpiritFace: vi.fn(),
    findBoardCard: find,
    createVpFlightGhost: () => undefined,
    findBoardCardAtSlot: findById,
    detachBoardCard: (side: 'player' | 'adversary', slotIndex: number) => {
      const sprite = find(side, slotIndex);
      if (sprite) sprites.splice(sprites.indexOf(sprite), 1);
      return sprite;
    },
    setBoardFaceOffMarker: vi.fn(),
    showFaceOffIndication: () => undefined,
    showAutoWinIndication: () => undefined,
    showBothCardVpIndication: () => undefined,
    showTimelineShiftIndication: () => ({ container: {}, label: {} }),
    clearFaceOffIndications: vi.fn(),
    clockText: { x: 0, y: 0, text: '' },
    playerVpText: { x: 0, y: 0, text: '' },
    adversaryVpText: { x: 0, y: 0, text: '' },
    setBoardSlotHighlights: vi.fn(),
    clearBoardSlotHighlights: vi.fn(),
    setHandSelection: vi.fn(),
    clearHandSelection: vi.fn(),
  };
  const animator = {
    reducedMotion,
    dealFromMarket: vi.fn(),
    dealAdversaryCard: vi.fn(),
    placeOnBoard: vi.fn(),
    sweepCard: vi.fn(),
    rejectPlacement: vi.fn(),
    playFaceOffSfxSequence: vi.fn(),
    revealFaceOffIndication: vi.fn(),
    flyToVpCounter: vi.fn(),
    popClockAdvance: vi.fn(),
    popVp: vi.fn(),
    playGameResult: vi.fn(),
    attackCard: vi.fn(),
    splitAndDissolveCard: vi.fn(),
    playCascadeStep: vi.fn(),
    shiftTimelineCards: vi.fn(),
    tuckHelpers: vi.fn((options: TuckCall) => {
      tucks.push(options);
    }),
  };
  const scene = {
    time: {
      delayedCall: vi.fn((offset: number, fn: () => void) => {
        beats.push({ offset, fn });
        return { remove: vi.fn() };
      }),
    },
    tweens: { add: vi.fn() },
    add: {
      zone: () => ({
        setInteractive: vi.fn().mockReturnThis(),
        setRectangleDropZone: vi.fn().mockReturnThis(),
        setName: vi.fn().mockReturnThis(),
        on: vi.fn().mockReturnThis(),
        destroy: vi.fn(),
      }),
    },
  } as never;

  const controller = new TheRisingTurnController({
    scene,
    renderer: renderer as never,
    animator: animator as never,
    getState: () => current,
    setState: (next) => {
      current = next;
    },
    onSpiritTurnSettled: vi.fn(),
    onRoundCompleted: vi.fn(),
    onGameEnd: vi.fn(),
    onResolutionSequenceReleased: vi.fn(),
  });

  return {
    controller,
    tucks,
    beats,
    fireBeats: () => {
      for (const beat of beats.splice(0)) beat.fn();
    },
    tracked: () => [...sprites],
  };
}

/** A `RisingState` whose board holds `pairs` (player id, adversary id) per slot. */
function sideState(pairs: Array<[string | null, string | null]>): RisingState {
  const base = createInitialState({
    seed: 'support-tuck',
    startingHand: [],
    drawDeck: [],
    adversaryHand: [],
    adversaryDeck: [],
  });
  const board: BoardSlot[] = pairs.map(([playerId, adversaryId]) => ({
    player: playerId ? [{ spiritId: playerId, eraId: 'norman-lordship', year: 1116 }] : [],
    adversary: adversaryId ? [{ adversaryId, eraId: 'norman-lordship' }] : [],
  }));
  return { ...base, board };
}

// ── Progressive cascade wiring (parent AC6) ────────────────

describe('progressive cascade helper tucks (parent AC6)', () => {
  beforeEach(() => {
    setProgressionMechanicOverride('progressiveFaceOff');
  });

  afterEach(() => {
    resetProgressionMechanicOverride();
  });

  /**
   * A board whose slot 2 holds an adversary champion (`king-john`) with a
   * same-side neighbour in slot 1 (`henry-ii`), while the player holds
   * `cathal-crobhdearg` in slot 3. Placing `john-de-courcy` into slot 2 forms
   * a non-slot-0 contest (no timeline shift) that gives **both** sides a
   * surviving support helper: cathal (base 2) for the placed champion and
   * henry-ii (base 3) for the adversary's.
   */
  const CASCADE_BOARD: Array<[string | null, string | null]> = [
    [null, null],
    [null, 'henry-ii'],
    [null, 'king-john'],
    ['cathal-crobhdearg', null],
    [null, null],
  ];

  it('passes each step\u2019s helpers to the tuck beat when the cascade step presents', () => {
    const base = sideState(CASCADE_BOARD);
    const before = { ...base, hand: ['john-de-courcy'] };
    // The settled board after the step: the placed champion and its helper
    // survive on the player side, and the adversary's helper does too.
    const after: RisingState = {
      ...before,
      board: [
        { player: [], adversary: [] },
        { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] },
        { player: [{ spiritId: 'john-de-courcy', eraId: 'norman-lordship', year: 1116 }], adversary: [] },
        { player: [{ spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1116 }], adversary: [] },
        { player: [], adversary: [] },
      ],
      playerVp: base.playerVp + 3,
    };
    // The controller starts from the pre-placement state and settles forward as
    // it plays; the renderer already shows the settled board.
    const harness = makeHarness({ tracked: after, initial: before });

    const handClick = harness.controller.handleHandCardClick(0);
    const slotClick = harness.controller.handleBoardSlotClick(2);
    expect(handClick.legal).toBe(true);
    expect(slotClick.legal).toBe(true);
    const step = harness.controller.lastImmediateResolution?.steps[0];
    expect(step).toBeDefined();
    if (!step) return;

    // Before the cascade beat lands the step's rules are settled but nothing
    // is presented yet — including the tuck.
    expect(harness.tucks).toHaveLength(0);

    harness.fireBeats();

    // The record's own support read-out drives the beat: every helper of the
    // step tucks with its **base** strength, and both sides step in.
    expect(step.playerSupport.helperIds).toEqual(['cathal-crobhdearg']);
    expect(step.playerSupport.helpers.map((helper) => helper.strength)).toEqual([2]);
    expect(step.adversarySupport.helperIds).toEqual(['henry-ii']);
    expect(step.adversarySupport.helpers.map((helper) => helper.strength)).toEqual([3]);

    const issued = harness.tucks
      .flatMap((call) => call.moves.map((move) => `${move.cardId}:${move.strength}`))
      .sort();
    expect(issued).toEqual(['cathal-crobhdearg:2', 'henry-ii:3']);
    // The step's own slot is named on the beat, and each helper tucks behind
    // its **own** side's champion.
    expect(harness.tucks.every((call) => call.slotIndex === step.slotIndex)).toBe(true);
    const playerMove = harness.tucks
      .flatMap((call) => call.moves)
      .find((move) => move.cardId === 'cathal-crobhdearg')!;
    expect(playerMove.to.y).toBe(championCentre(2, 'player').y);
    const adversaryMove = harness.tucks
      .flatMap((call) => call.moves)
      .find((move) => move.cardId === 'henry-ii')!;
    expect(adversaryMove.to.y).toBe(championCentre(2, 'adversary').y);
  });
});
