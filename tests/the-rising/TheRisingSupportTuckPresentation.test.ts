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
import {
  resolveBoardFaceOffs,
  resolveFillTriggeredBoard,
  loopBoardToStateBoard,
  stateBoardToLoopBoard,
  type BoardFaceOffResolution,
  type FillTriggeredResolution,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { formatSupportReadOut, RISING_BOARD_CARD_OFFSET } from '../../src/scenes/TheRisingRenderer';
import {
  RISING_CARD_W,
  RISING_HELPER_TUCK_INSET_FRACTION,
} from '../../src/scenes/TheRisingConstants';
import { attackBeatOffset } from '../../src/scenes/TheRisingAnimator';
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

/** A content-backed loop board for a `(player, adversary)` board layout. */
function loopBoard(pairs: Array<[string | null, string | null]>): LoopBoard {
  return stateBoardToLoopBoard(sideState(pairs));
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

/** The settled state after a full-board resolution (losers removed). */
function settledAfter(
  before: RisingState,
  resolution: BoardFaceOffResolution | FillTriggeredResolution,
): RisingState {
  return {
    ...before,
    board: loopBoardToStateBoard(resolution.swept, before.board),
    playerVp: before.playerVp + resolution.playerVpGained,
    adversaryVp: before.adversaryVp + resolution.adversaryVpGained,
  };
}

/**
 * A full board whose face-offs give support on both sides, including an end
 * slot with a single helper: the adversary wins every contested slot, so its
 * helpers survive while the player's (removed as their own slot's loser) do
 * not — the graceful-degradation case, on the same fixture.
 */
const FULL_BOARD: Array<[string | null, string | null]> = [
  ['ruaidri-ua-conchobair', 'henry-ii'],
  ['aoife-mac-murrough', 'king-john'],
  ['cathal-crobhdearg', 'william-de-burgh'],
  ['finghin-mac-carthaigh', 'maurice-fitzgerald-offaly'],
  // Adult windows disjoint: a void slot with no battle, hence no tuck.
  ['hugh-de-lacy', 'thomas-de-clare'],
];

/**
 * A side-full board (the player holds every slot, the adversary only some), so
 * the fill-triggered resolution mixes contested face-offs with auto-wins.
 */
const SIDE_FULL_BOARD: Array<[string | null, string | null]> = [
  ['ruaidri-ua-conchobair', 'henry-ii'],
  ['aoife-mac-murrough', 'king-john'],
  ['cathal-crobhdearg', 'william-de-burgh'],
  ['hugh-de-lacy', null],
  ['finghin-mac-carthaigh', null],
];

/** The tuck call for one slot, when the controller issued one. */
function tuckAt(harness: Harness, slotIndex: number): TuckCall | undefined {
  return harness.tucks.find((call) => call.slotIndex === slotIndex);
}

describe('end-of-board helper tucks (parent AC6)', () => {
  it('tucks each side\u2019s surviving helpers behind the contested card and back on the pair beat', () => {
    const before = sideState(FULL_BOARD);
    const resolution = resolveBoardFaceOffs(loopBoard(FULL_BOARD));
    const after = settledAfter(before, resolution);
    const harness = makeHarness({ tracked: after });

    harness.controller.applyBoardResolution(before, after, resolution);
    // Every scheduled beat, captured before firing them.
    const beatOffsets = harness.beats.map((beat) => beat.offset);
    harness.fireBeats();

    // One tuck beat per contested slot (the void slot 4 has no battle).
    expect([...new Set(harness.tucks.map((call) => call.slotIndex))]).toEqual([0, 1, 2, 3]);

    // Every tuck beat runs on that pair's attack offset — in parallel with the
    // fight, so the per-slot beat budget is unchanged (AC9).
    expect(beatOffsets).toContain(attackBeatOffset(0));
    expect(beatOffsets).toContain(attackBeatOffset(3));
    // Exactly one beat per contested slot: the tuck never adds a beat of its
    // own to the gated timeline.
    for (const slotIndex of [0, 1, 2, 3]) {
      expect(beatOffsets.filter((offset) => offset === attackBeatOffset(slotIndex))).toHaveLength(1);
    }

    // Slot 0 is an **end slot**: the adversary's single surviving helper
    // (king-john, base strength 3) tucks in behind the adversary champion from
    // its own side of the slot, one inset short of the champion's centre.
    const endSlot = tuckAt(harness, 0);
    expect(endSlot).toBeDefined();
    expect(endSlot?.moves.map((move) => move.cardId)).toEqual(['king-john']);
    const endMove = endSlot!.moves[0];
    expect(endMove.strength).toBe(3);
    const adversaryChampion = championCentre(0, 'adversary');
    expect(endMove.to).toEqual({
      x: adversaryChampion.x + RISING_CARD_W * RISING_HELPER_TUCK_INSET_FRACTION,
      y: adversaryChampion.y,
    });
    // It starts from (and returns to) its own board slot.
    expect(endMove.from).toEqual({ x: SLOT_CENTRES[1].x, y: adversaryChampion.y });

    // The player's slot-0 helper (aoife) lost her own contest in slot 1 and
    // left the board, so no player tuck is issued there: the support rule
    // never removes a helper, but a card that already left cannot tuck.
    expect(endSlot!.moves.some((move) => move.cardId === 'aoife-mac-murrough')).toBe(false);

    // Middle slot 1: the adversary's two helpers both step in behind their
    // own champion — the one from the left slot tucks from the left, the one
    // from the right slot from the right (parent AC6: "each side's").
    const middle = harness.tucks.filter((call) => call.slotIndex === 1);
    const middleMoves = middle.flatMap((call) => call.moves.map((move) => move.cardId));
    expect(middleMoves.sort()).toEqual(['henry-ii', 'william-de-burgh'].sort());
    const adversaryChampionOne = championCentre(1, 'adversary');
    const inset = RISING_CARD_W * RISING_HELPER_TUCK_INSET_FRACTION;
    const moves = middle.flatMap((call) => call.moves);
    const leftHelper = moves.find((move) => move.cardId === 'henry-ii')!;
    const rightHelper = moves.find((move) => move.cardId === 'william-de-burgh')!;
    // Both tuck behind the adversary champion (never the player's).
    expect(leftHelper.to.y).toBe(adversaryChampionOne.y);
    expect(rightHelper.to.y).toBe(adversaryChampionOne.y);
    // Approached from their own side of the contested slot, one inset short.
    expect(leftHelper.to.x).toBe(adversaryChampionOne.x - inset);
    expect(rightHelper.to.x).toBe(adversaryChampionOne.x + inset);

    // No tuck ever outlives the board: every move targets a tracked sprite.
    const trackedIds = new Set(harness.tracked().map((card) => card.cardId));
    for (const call of harness.tucks) {
      for (const move of call.moves) {
        expect(trackedIds.has(move.cardId)).toBe(true);
      }
    }
  });

  it('drives the tuck beat for the fill-triggered (side-full) resolution too, and never for an auto-win slot', () => {
    const before = sideState(SIDE_FULL_BOARD);
    const resolution = resolveFillTriggeredBoard(loopBoard(SIDE_FULL_BOARD));
    const after = settledAfter(before, resolution);
    const harness = makeHarness({ tracked: after });

    harness.controller.applyBoardResolution(before, after, resolution);
    harness.fireBeats();

    // Only the contested slots (0–2) get a tuck; the unopposed auto-wins on
    // slots 3 and 4 have no support read-out and no helper to step in.
    expect([...new Set(harness.tucks.map((call) => call.slotIndex))]).toEqual([0, 1, 2]);
    expect(tuckAt(harness, 3)).toBeUndefined();
    expect(tuckAt(harness, 4)).toBeUndefined();

    // Slot 1's surviving helpers from both sides tuck behind their champions.
    const slotOne = harness.tucks
      .filter((call) => call.slotIndex === 1)
      .flatMap((call) => call.moves.map((move) => `${move.cardId}:${move.strength}`));
    expect(slotOne.sort()).toEqual(['henry-ii:3', 'cathal-crobhdearg:2'].sort());
  });

  it('requests the tuck beat under reduced motion too, so the animator can settle it without travel', () => {
    const before = sideState(FULL_BOARD);
    const resolution = resolveBoardFaceOffs(loopBoard(FULL_BOARD));
    const after = settledAfter(before, resolution);
    // Reduced motion fires every beat on the commit tick, so the scheduled
    // tucks run before this call returns.
    const harness = makeHarness({ tracked: after, reducedMotion: true });

    harness.controller.applyBoardResolution(before, after, resolution);

    // The controller still asks for the beat: the animator's reduced-motion
    // path is what skips the travel, and the panel read-out carries the same
    // information on the same tick (AC6).
    expect(harness.tucks.length).toBeGreaterThan(0);
    expect(harness.tucks.some((call) => call.moves.length > 0)).toBe(true);
    // Every tuck still targets a live board card (nothing is removed).
    const trackedIds = new Set(harness.tracked().map((card) => card.cardId));
    for (const call of harness.tucks) {
      for (const move of call.moves) {
        expect(trackedIds.has(move.cardId)).toBe(true);
      }
    }
  });
});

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
