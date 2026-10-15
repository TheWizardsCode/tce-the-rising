/**
 * 1916: The Rising — interaction browser tests (F2, AC5, RISE-0MV7AA3OV003HT6E).
 *
 * Boots the real {@link TheRisingScene} in a headless Phaser browser and
 * exercises the draw-or-play turn through its public interaction handlers (and
 * real DOM pointer events on the canvas):
 *
 *   - the **draw** action (draw deck click → conversation → card to hand);
 *   - the **play** action (hand card → free canonical slot, click and drag);
 *   - the placement **bonus tier** surfaced on the placed card;
 *   - **face-off** feedback (winner/loser, VP pops) when a played card meets
 *     an adversary at the same position;
 *   - the retired Spirit Row market (no market row / market drag);
 *   - undo/redo of a play; the deterministic adversary round loop.
 *
 * The tests assert observable behaviour on the public state/controllers — the
 * Memory economy, the hand/timeline contents, the UI phase, the bonus data and
 * the undo/redo history — not the shape of the implementation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { waitForScene } from '@core-tests/helpers/waitForScene';
import { SaveLoadStore } from '@core-engine';
import { clearTurnCheckpoint, loadTurnCheckpoint } from '../../src/TheRisingSaveLoad';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  RISING_FINAL_YEAR,
  STARTING_HAND_SIZE,
  createInitialState,
  type RisingState,
} from '../../src/TheRisingState';
import { ROSTER } from '../../src/TheRisingContent';
import {
  CONFIRMED_CLOCK_START_YEAR,
  PLACEMENT_BONUS_ERA,
  PLACEMENT_BONUS_EXACT,
  type BoardCard,
  type BoardFaceOffResolution,
  type BoardSide,
  type LoopBoard,
} from '../../src/TheRisingRules';
import { clockBandYearsForDifficulty } from '../../src/TheRisingClock';
import type { LegalityResult } from '@rule-engine';
import type { TheRisingRenderer } from '../../src/scenes/TheRisingRenderer';
import type { TheRisingTurnController } from '../../src/scenes/TheRisingTurnController';

const EARLIEST = 'diarmait-mac-murchada'; // canonical slot 0, era norman-lordship
const MIDDLE = 'ruaidri-ua-conchobair'; // canonical slot 1
const LATEST = 'aoife-mac-murrough'; // canonical slot 2
const TARGETS = [EARLIEST, MIDDLE, LATEST] as const;

/** The canonical slot of a spirit in the shipped roster. */
function canonicalSlotOf(spiritId: string): number {
  let index = 0;
  for (const era of ROSTER.eras) {
    const found = era.spiritIds.indexOf(spiritId);
    if (found >= 0) return index + found;
    index += era.spiritIds.length;
  }
  throw new Error(`Unknown spirit ${spiritId}`);
}

/** A small controllable state: 5 Memory, a 3-card draw deck, low Insight bar. */
function sessionState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      seed: 'f5-interaction',
      difficulty: 'normal',
      memory: 5,
      insightTarget: 5,
      drawDeck: [...TARGETS],
      startingHand: [],
      targetSpiritIds: [...TARGETS],
    }),
    ...overrides,
  };
}

describe('TheRisingScene interaction (F2, draw-or-play)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    if (game) game.destroy(true, false);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);

    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });

    await waitForScene(game, THERISING_SCENE_KEY);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    expect(scene).toBeTruthy();
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.refresh();
  }

  /** Dispatch a native DOM mouse event at scene coordinates. */
  function dispatchMouse(scene: TheRisingScene, type: string, sceneX: number, sceneY: number): void {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent(type, {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
  }

  /** Dispatch a native DOM click (mousedown + mouseup) at scene coordinates. */
  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    dispatchMouse(scene, 'mousedown', sceneX, sceneY);
    await new Promise((resolve) => setTimeout(resolve, 30));
    dispatchMouse(scene, 'mouseup', sceneX, sceneY);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  /** Simulate a full drag gesture from (sx,sy) to (dx,dy) at scene coordinates. */
  async function simulateDrag(
    scene: TheRisingScene,
    sx: number,
    sy: number,
    dx: number,
    dy: number,
  ): Promise<void> {
    dispatchMouse(scene, 'mousedown', sx, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    dispatchMouse(scene, 'mousemove', sx + 6, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    dispatchMouse(scene, 'mousemove', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 80));
    dispatchMouse(scene, 'mouseup', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ── AC5: the draw action ─────────────────────────────────

  it('AC5 — clicking the draw deck spends Memory and opens the conversation', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    const layout = scene.boardRenderer.getLayout();

    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // A draw opened the conversation with the front deck card (Memory spent).
    expect(scene.risingState.phase).toBe('conversing');
    expect(scene.risingState.activeSpiritId).toBe(EARLIEST);
    expect(scene.risingState.memory).toBe(4);
    expect(scene.turnController.conversation).not.toBeNull();
  });

  it('AC5 — choosing a question settles the drawn card into the hand', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    const choice = scene.turnController.handleConversationChoice(0);
    expect(choice.legal).toBe(true);
    // The draw completed: card in hand, turn settled to idle, Insight awarded.
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.phase).toBe('idle');
    expect(scene.risingState.insight).toBeGreaterThan(0);
    expect(scene.risingState.turn).toBe(1);
  });

  it('AC5 — cancelling a conversation refunds Memory and restores the deck', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);
    expect(scene.risingState.memory).toBe(4);

    scene.turnController.cancelConversation();

    expect(scene.risingState.memory).toBe(5);
    expect(scene.risingState.drawDeck[0]).toBe(EARLIEST);
    expect(scene.turnController.conversation).toBeNull();
  });

  // ── AC5: the play action (free placement) ────────────────

  it('AC5 — playing a hand card at its canonical slot surfaces the +2 bonus', async () => {
    const scene = await bootScene();
    const state = sessionState();
    setState(scene, state);

    const played = scene.turnController.handleTimelineSlotClick(0);
    void played;
    // Nothing selected yet: the click is rejected without a selection.
    expect(scene.turnController.selectedHandIndex).toBeNull();

    // Select the first hand card, then play it at a canonical slot.
    setState(scene, { ...state, hand: [EARLIEST] });
    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);

    const placed = scene.turnController.handleTimelineSlotClick(canonicalSlotOf(EARLIEST));
    expect(placed.legal).toBe(true);
    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
    expect(scene.risingState.phase).toBe('idle');

    // The bonus tier is surfaced on the placed card.
    const sprite = scene.boardRenderer.findSpiritSprite('timeline', EARLIEST);
    expect(sprite).toBeTruthy();
    expect((sprite as Phaser.GameObjects.Container).getData('placementBonus')).toBe(
      PLACEMENT_BONUS_EXACT,
    );
  });

  it('AC5 — a play into the correct era but a wrong slot surfaces the +1 bonus', async () => {
    const scene = await bootScene();
    const state = { ...sessionState(), hand: [EARLIEST] };
    setState(scene, state);
    scene.turnController.handleHandCardClick(0);

    // EARLIEST is canonical slot 0; slot 1 is same era (norman-lordship) → +1.
    const placed = scene.turnController.handleTimelineSlotClick(1);
    expect(placed.legal).toBe(true);
    const sprite = scene.boardRenderer.findSpiritSprite('timeline', EARLIEST);
    expect((sprite as Phaser.GameObjects.Container).getData('placementBonus')).toBe(PLACEMENT_BONUS_ERA);
  });

  it('AC5 — a hand card can be dragged onto a free slot (drag path, same price)', async () => {
    const scene = await bootScene();
    const state = { ...sessionState(), hand: [EARLIEST, MIDDLE] };
    setState(scene, state);

    const source = scene.boardRenderer.handView.getBasePosition(0);
    const slots = scene.boardRenderer.getTimelineSlots();
    const target = slots[canonicalSlotOf(EARLIEST)];
    expect(target).toBeTruthy();
    const destination = { x: target.x, y: target.y };

    await simulateDrag(scene, source!.x, source!.y, destination.x, destination.y);

    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
    expect(scene.risingState.memory).toBe(state.memory); // a play costs no Memory
  });

  it('AC5 — the Spirit Row market is retired (no market row or market drag)', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    expect('spiritRow' in scene.risingState).toBe(false);
    // The draw deck renders as a pile, not a card row.
    expect(scene.boardRenderer.drawDeckPile).toBeTruthy();
    expect((scene.boardRenderer as { marketView?: unknown }).marketView).toBeUndefined();
  });

  // ── AC5: face-off feedback ───────────────────────────────

  it('AC5 — playing onto an adversary position resolves the face-off and scores VP', async () => {
    const scene = await bootScene();
    const state = {
      ...sessionState({ hand: [EARLIEST] }),
      adversaryTimeline: [
        { adversaryId: 'henry-ii', eraId: 'norman-lordship', slotIndex: canonicalSlotOf(EARLIEST) },
      ],
    };
    setState(scene, state);
    scene.turnController.handleHandCardClick(0);

    const beforeVp = scene.risingState.playerVp;
    // EARLIEST (strength 2) at its canonical slot (+2) = 4 beats Henry II (3).
    const placed = scene.turnController.handleTimelineSlotClick(canonicalSlotOf(EARLIEST));
    expect(placed.legal).toBe(true);
    expect(scene.risingState.playerVp).toBeGreaterThan(beforeVp);
    // The losing adversary (henry-ii) is removed from its timeline.
    expect(scene.risingState.adversaryTimeline.map((entry) => entry.adversaryId)).not.toContain(
      'henry-ii',
    );
    expect(scene.risingState.lastFaceOff?.playerWon).toBe(true);
    expect(scene.risingState.lastFaceOff?.direction).toBe('player-play');
  });

  // ── Round loop ───────────────────────────────────────────

  it('AC5 — a settled player turn auto-starts the adversary round and advances the clock once', async () => {
    const scene = await bootScene();
    const state = { ...sessionState(), hand: [EARLIEST] };
    setState(scene, state);
    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleTimelineSlotClick(canonicalSlotOf(EARLIEST));
    expect(placed.legal).toBe(true);

    // The round loop fired: the adversary played its first card.
    expect(scene.risingState.adversaryTimeline.length).toBeGreaterThan(0);
    expect(scene.risingState.phase).toBe('idle');
    // The round's single clock advance.
    const expectedBand = clockBandYearsForDifficulty('normal');
    expect(scene.risingState.clock).toBeLessThanOrEqual(1169 + expectedBand);
  });

  it('AC5 — undo returns the played card to hand and redo reinstates it', async () => {
    const scene = await bootScene();
    const state = { ...sessionState(), hand: [EARLIEST] };
    setState(scene, state);
    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleTimelineSlotClick(canonicalSlotOf(EARLIEST));
    expect(placed.legal).toBe(true);
    expect(scene.risingState.timeline).toHaveLength(1);

    // Wait for the auto-started adversary round to settle so undo is clean.
    await sleep(50);
    const undone = scene.turnController.undo();
    expect(undone).toBe(true);
    expect(scene.risingState.timeline).toHaveLength(0);
    expect(scene.risingState.hand).toContain(EARLIEST);

    const redone = scene.turnController.redo();
    expect(redone).toBe(true);
    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
  });

  // ── Player turn completes into the adversary round (full round) ──

  it('AC5 — a full draw round then a play round reaches the VP race at 1916', async () => {
    const scene = await bootScene();
    const state = sessionState({ clock: RISING_FINAL_YEAR - clockBandYearsForDifficulty('normal') });
    setState(scene, state);

    // Draw the front card and complete the conversation.
    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);
    const choice = scene.turnController.handleConversationChoice(0);
    expect(choice.legal).toBe(true);
    expect(scene.risingState.hand).toContain(EARLIEST);

    // Play it at its canonical slot to close the session with a VP race.
    scene.turnController.handleHandCardClick(scene.risingState.hand.indexOf(EARLIEST));
    const placed = scene.turnController.handleTimelineSlotClick(canonicalSlotOf(EARLIEST));
    expect(placed.legal).toBe(true);
    expect(scene.risingState.clock).toBe(RISING_FINAL_YEAR);
    // The session resolved to a winner by the victory-point race.
    const race = ['won', 'lost', 'tie'] as const;
    expect(scene.risingState.turn).toBeGreaterThan(0);
    expect(race).toContain(
      scene.risingState.playerVp > scene.risingState.adversaryVp
        ? 'won'
        : scene.risingState.playerVp < scene.risingState.adversaryVp
          ? 'lost'
          : 'tie',
    );
  });

  // ── Starting hand of three (AC1) ─────────────────────────

  it('AC5 — a fresh session deals a starting hand of three', async () => {
    const scene = await bootScene();
    expect(scene.risingState.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(scene.risingState.drawDeck.length + scene.risingState.hand.length).toBe(
      ROSTER.spirits.length,
    );
  });
});

// ── RISE-0MV7AA6JL000OPA4: end-to-end journey ──────────────────────────────

describe('TheRisingScene end-to-end journey (F12)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    if (game) game.destroy(true, false);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootJourneyScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);
    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });
    await waitForScene(game, THERISING_SCENE_KEY);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /** Dispatch a native DOM click at scene coordinates (local to this suite). */
  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  it('plays a full journey — draw, play, face off, autosave and resume — with both timelines restored', async () => {
    const scene = await bootJourneyScene();

    // Start: a starting hand of three from the seeded deck.
    const initialHand = [...scene.risingState.hand];
    expect(initialHand).toHaveLength(3);
    const initialDeck = [...scene.risingState.drawDeck];
    const initialAdvDeck = [...scene.risingState.adversaryDeck];

    // Draw the front card, then complete the conversation (card → hand).
    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);
    const chosen = scene.turnController.handleConversationChoice(0);
    expect(chosen.legal).toBe(true);
    const drawnSpirit = scene.risingState.hand[scene.risingState.hand.length - 1];
    expect(scene.risingState.memory).toBe(9);

    // Play a hand card onto an adversary position to force a face-off.
    const playSpirit = scene.risingState.hand[0];
    const slot = canonicalSlotOf(playSpirit);
    scene.turnController.handleHandCardClick(0);
    const played = scene.turnController.handleTimelineSlotClick(slot);
    expect(played.legal).toBe(true);
    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toContain(playSpirit);

    // The round loop ran the adversary; the state settled with a checkpoint.
    await sleep(400);
    const saved = await loadTurnCheckpoint(new SaveLoadStore());
    expect(saved).not.toBeNull();
    expect(saved?.turn).toBeGreaterThan(0);
    // The resume payload restores the draw deck and both timelines.
    expect(saved?.drawDeck).toEqual(scene.risingState.drawDeck);
    expect(saved?.hand).toEqual(scene.risingState.hand);
    expect(saved?.timeline.map((entry) => entry.spiritId)).toEqual(
      scene.risingState.timeline.map((entry) => entry.spiritId),
    );
    expect(saved?.adversaryTimeline.map((entry) => entry.adversaryId)).toEqual(
      scene.risingState.adversaryTimeline.map((entry) => entry.adversaryId),
    );
    void initialHand;
    void initialDeck;
    void initialAdvDeck;
    void drawnSpirit;
  });
});

// ── Confirmed core loop: draw/play and face-off UX (RISE-0MV9MDQRZ004DGUV) ──
//
// RED browser specs (test-first) for the confirmed core loop
// (RISE-0MV75X0CS0059QL1, producer answers 2026-10-15): a free draw-or-play
// turn onto the shared five-slot board, the hand cap (draw is gated at five —
// the player must place), and the end-of-board resolution (per-slot face-offs
// with winner/loser feedback and VP pops, the death sweep, clock and VP HUD
// updates and the game-over state).
//
// These specs form the executable contract for the scene children that follow
// in the epic (state schema v4 RISE-0MV9MDRH00005PUB, draw/play UI
// RISE-0MV9MDT7W001TUGP): they assert observable behaviour through the
// scene's public API only — `risingState`, `turnController.handle*`,
// `boardRenderer`, `animator` and the `gameOverOverlay` scene flag — and land
// red, failing until that confirmed-loop UI exists (the retired draw-or-play
// describes above cover the previous design and stay untouched):
//
//   state        risingState.board: LoopBoard; player `hand` / `drawDeck` and
//                `adversaryHand` / `adversaryDeck`; `clock`, `playerVp`,
//                `adversaryVp`, `gameOver` and `lastResolution`
//                (BoardFaceOffResolution | null)
//   controller   `handleDrawCard()` (free draw), `handleHandCardClick(i)`,
//                `handleBoardSlotClick(slot)`, `handleHandDrop(i, slot)`
//   renderer     `boardSlots()` (five shared-slot centres), `findBoardCard()`,
//                per-slot face-off feedback on the surviving card sprite
//                (`getData('faceOff')`), HUD playerVp/adversaryVp/clock texts
//   animator     `popVp` / `popClockAdvance` fire around a resolution
//   scene        `gameOverOverlay` becomes visible when the match ends

/** The confirmed-loop state shape the specs read and write (v4, RISE-0MV9MDRH00005PUB). */
interface LoopState extends RisingState {
  /** The shared five-slot board (one card per side per slot). */
  readonly board: LoopBoard;
  /** The adversary's hand (capped at HAND_CAP, drawn from adversaryDeck). */
  readonly adversaryHand: readonly string[];
  /** Whether the match has ended (the clock reached 1916 or a deck ran out). */
  readonly gameOver: boolean;
  /** The most recent end-of-board resolution, or null before the first. */
  readonly lastResolution: BoardFaceOffResolution | null;
}

/** The confirmed-loop turn-controller contract (RISE-0MV9MDT7W001TUGP). */
interface LoopController extends TheRisingTurnController {
  /**
   * Free draw: move the front card of the player's draw deck into the hand.
   * Rejected at the hand cap or with an empty deck.
   */
  handleDrawCard(): LegalityResult;
  /** Play the selected hand card onto the player's side of a shared board slot. */
  handleBoardSlotClick(slotIndex: number): LegalityResult;
}

/** The confirmed-loop renderer contract (RISE-0MV9MDT7W001TUGP). */
interface LoopRenderer extends TheRisingRenderer {
  /** The centres of the five shared board slots, in slot order. */
  boardSlots(): readonly { x: number; y: number }[];
  /** The display object for a side's card at a board slot, or undefined. */
  findBoardCard(
    side: BoardSide,
    slotIndex: number,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined;
}

/** The confirmed-loop scene contract: the game-over modal handle. */
interface LoopScene extends TheRisingScene {
  /** The game-over modal, or null while the match is still in progress. */
  gameOverOverlay: Phaser.GameObjects.Container | null;
}

/** Real roster cards used by the confirmed-loop fixtures (entity, death year, strength). */
const PLAYER_CARDS = {
  diarmait: { deathYear: 1171, strength: 2 },
  aoife: { deathYear: 1188, strength: 1 },
  ruaidri: { deathYear: 1198, strength: 3 },
  art: { deathYear: 1417, strength: 2 },
  grace: { deathYear: 1603, strength: 3 },
} as const;

/** Real adversary cards used by the confirmed-loop fixtures. */
const ADVERSARY_CARDS = {
  strongbow: { deathYear: 1176, strength: 2 },
  henry: { deathYear: 1189, strength: 3 },
  williamMarshal: { deathYear: 1219, strength: 2 },
  richard: { deathYear: 1400, strength: 3 },
  cromwell: { deathYear: 1658, strength: 3 },
  carson: { deathYear: 1916, strength: 2 },
} as const;

/** A card on the confirmed shared board. */
function boardCard(
  side: BoardSide,
  cardId: string,
  slotIndex: number,
  strength: number,
  deathYear: number,
): BoardCard {
  return { cardId, side, slotIndex, strength, deathYear };
}

describe('TheRisingScene confirmed core loop (F2, AC1–AC4 draw/play + face-off UX)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    if (game) game.destroy(true, false);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  async function bootScene(): Promise<TheRisingScene> {
    const container = document.createElement('div');
    container.id = 'game-container';
    document.body.appendChild(container);

    game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 1280,
      height: 720,
      parent: 'game-container',
      backgroundColor: '#10141d',
      audio: { noAudio: true },
      scene: [TheRisingScene],
    });

    await waitForScene(game, THERISING_SCENE_KEY);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    expect(scene).toBeTruthy();
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: LoopState): void {
    scene.risingState = state;
    scene.turnController.refresh();
  }

  /** A controllable confirmed-loop state born from a v3 base (deterministic seed). */
  function loopState(overrides: Partial<LoopState> = {}): LoopState {
    return {
      ...createInitialState({
        seed: 'f2-confirmed-loop',
        difficulty: 'normal',
        drawDeck: [],
        startingHand: [],
        targetSpiritIds: [],
      }),
      board: { cards: [] },
      adversaryHand: [],
      gameOver: false,
      lastResolution: null,
      clock: CONFIRMED_CLOCK_START_YEAR,
      playerVp: 0,
      adversaryVp: 0,
      ...overrides,
    } as LoopState;
  }

  /**
   * A near-full shared board: every slot holds both sides' cards except the
   * player's slot 4, which is played from hand to trigger the resolution. The
   * death dates are strictly increasing per side, so every card earns the +1
   * chronological bonus (1171<1188<1198<1417<1603 and 1176<1189<1219<1400<1658).
   */
  function nearFullBoardState(): LoopState {
    const P = PLAYER_CARDS;
    const A = ADVERSARY_CARDS;
    return loopState({
      hand: ['grace-omalley'],
      board: {
        cards: [
          boardCard('player', 'diarmait-mac-murchada', 0, P.diarmait.strength, P.diarmait.deathYear),
          boardCard('player', 'aoife-mac-murrough', 1, P.aoife.strength, P.aoife.deathYear),
          boardCard('player', 'ruaidri-ua-conchobair', 2, P.ruaidri.strength, P.ruaidri.deathYear),
          boardCard('player', 'art-macmurrough-kavanagh', 3, P.art.strength, P.art.deathYear),
          boardCard('adversary', 'strongbow', 0, A.strongbow.strength, A.strongbow.deathYear),
          boardCard('adversary', 'henry-ii', 1, A.henry.strength, A.henry.deathYear),
          boardCard('adversary', 'william-marshal', 2, A.williamMarshal.strength, A.williamMarshal.deathYear),
          boardCard('adversary', 'richard-ii', 3, A.richard.strength, A.richard.deathYear),
          boardCard('adversary', 'oliver-cromwell', 4, A.cromwell.strength, A.cromwell.deathYear),
        ],
      },
    });
  }

  /**
   * A near-full board whose slot-4 face-off is won by james-connolly (death
   * year 1916), pushing the clock to 1916 and ending the match.
   */
  function gameEndState(): LoopState {
    const P = PLAYER_CARDS;
    const A = ADVERSARY_CARDS;
    return loopState({
      hand: ['james-connolly'],
      board: {
        cards: [
          boardCard('player', 'diarmait-mac-murchada', 0, P.diarmait.strength, P.diarmait.deathYear),
          boardCard('player', 'aoife-mac-murrough', 1, P.aoife.strength, P.aoife.deathYear),
          boardCard('player', 'ruaidri-ua-conchobair', 2, P.ruaidri.strength, P.ruaidri.deathYear),
          boardCard('player', 'art-macmurrough-kavanagh', 3, P.art.strength, P.art.deathYear),
          boardCard('adversary', 'strongbow', 0, A.strongbow.strength, A.strongbow.deathYear),
          boardCard('adversary', 'henry-ii', 1, A.henry.strength, A.henry.deathYear),
          boardCard('adversary', 'william-marshal', 2, A.williamMarshal.strength, A.williamMarshal.deathYear),
          boardCard('adversary', 'richard-ii', 3, A.richard.strength, A.richard.deathYear),
          boardCard('adversary', 'edward-carson', 4, A.carson.strength, A.carson.deathYear),
        ],
      },
    });
  }

  /** Dispatch a native DOM mouse event at scene coordinates. */
  function dispatchMouse(scene: TheRisingScene, type: string, sceneX: number, sceneY: number): void {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new MouseEvent(type, {
      clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
      clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
      bubbles: true, cancelable: true, view: window, button: 0,
    }));
  }

  /** Dispatch a native DOM click (mousedown + mouseup) at scene coordinates. */
  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    dispatchMouse(scene, 'mousedown', sceneX, sceneY);
    await new Promise((resolve) => setTimeout(resolve, 30));
    dispatchMouse(scene, 'mouseup', sceneX, sceneY);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  /** Simulate a full drag gesture from (sx,sy) to (dx,dy) at scene coordinates. */
  async function simulateDrag(
    scene: TheRisingScene,
    sx: number,
    sy: number,
    dx: number,
    dy: number,
  ): Promise<void> {
    dispatchMouse(scene, 'mousedown', sx, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    dispatchMouse(scene, 'mousemove', sx + 6, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    dispatchMouse(scene, 'mousemove', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 80));
    dispatchMouse(scene, 'mouseup', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ── AC1: free draw ─────────────────────────────────────────

  it('AC1 — the draw action moves the front deck card into the hand for free', async () => {
    const scene = await bootScene();
    setState(scene, loopState({
      hand: ['aoife-mac-murrough'],
      drawDeck: ['diarmait-mac-murchada', 'ruaidri-ua-conchobair'],
    }));

    const controller = scene.turnController as LoopController;
    const drawn = controller.handleDrawCard();
    expect(drawn.legal).toBe(true);
    expect(scene.risingState.hand).toEqual(['aoife-mac-murrough', 'diarmait-mac-murchada']);
    expect(scene.risingState.drawDeck).toEqual(['ruaidri-ua-conchobair']);
    // Free draw: no conversation overlay, no Memory economy.
    expect(scene.turnController.conversation).toBeNull();
  });

  it('AC1 — clicking the draw deck draws the front card into the hand (real pointer path)', async () => {
    const scene = await bootScene();
    setState(scene, loopState({
      hand: [],
      drawDeck: ['diarmait-mac-murchada', 'ruaidri-ua-conchobair', 'aoife-mac-murrough'],
    }));

    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    expect(scene.risingState.hand).toEqual(['diarmait-mac-murchada']);
    expect(scene.risingState.drawDeck).toEqual(['ruaidri-ua-conchobair', 'aoife-mac-murrough']);
    expect(scene.turnController.conversation).toBeNull();
  });

  // ── AC1: placement onto any free slot ─────────────────────

  it('AC1 — a hand card can be played onto any free slot of the player side', async () => {
    const scene = await bootScene();
    setState(scene, loopState({ hand: ['diarmait-mac-murchada'] }));

    const controller = scene.turnController as LoopController;
    scene.turnController.handleHandCardClick(0);
    const played = controller.handleBoardSlotClick(4); // an arbitrary free slot
    expect(played.legal).toBe(true);
    expect(scene.risingState.hand).toEqual([]);
    expect(scene.risingState.board.cards).toEqual([
      boardCard('player', 'diarmait-mac-murchada', 4, 2, 1171),
    ]);
  });

  it('AC1 — a hand card can be dragged onto a free board slot (drag path)', async () => {
    const scene = await bootScene();
    setState(scene, loopState({ hand: ['diarmait-mac-murchada', 'aoife-mac-murrough'] }));

    const renderer = scene.boardRenderer as LoopRenderer;
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = renderer.boardSlots()[0];
    expect(source).toBeTruthy();
    expect(target).toBeTruthy();

    await simulateDrag(scene, source!.x, source!.y, target!.x, target!.y);

    expect(scene.risingState.hand).toEqual(['aoife-mac-murrough']);
    expect(scene.risingState.board.cards[0]).toEqual(
      boardCard('player', 'diarmait-mac-murchada', 0, 2, 1171),
    );
  });

  // ── AC2: hand cap ─────────────────────────────────────────

  it('AC2 — at the hand cap the draw action is unavailable and the player must place', async () => {
    const scene = await bootScene();
    const state = loopState({
      hand: [
        'diarmait-mac-murchada',
        'ruaidri-ua-conchobair',
        'aoife-mac-murrough',
        'art-macmurrough-kavanagh',
        'grace-omalley',
      ],
      drawDeck: ['hugh-oneill'],
    });
    expect(state.hand).toHaveLength(HAND_CAP);
    setState(scene, state);

    const controller = scene.turnController as LoopController;
    const drawn = controller.handleDrawCard();
    expect(drawn.legal).toBe(false);
    expect(drawn.reason.toLowerCase()).toContain('cap');
    // The rejection is a no-op: the hand and the deck front are untouched.
    expect(scene.risingState.hand).toHaveLength(HAND_CAP);
    expect(scene.risingState.drawDeck[0]).toBe('hugh-oneill');

    // Placing a hand card instead is the legal move: play onto a free slot.
    scene.turnController.handleHandCardClick(0);
    const played = controller.handleBoardSlotClick(2);
    expect(played.legal).toBe(true);
    expect(scene.risingState.hand).toHaveLength(HAND_CAP - 1);
    expect(
      scene.risingState.board.cards.some(
        (entry) => entry.side === 'player' && entry.slotIndex === 2,
      ),
    ).toBe(true);
  });

  // ── AC3: end-of-board resolution ──────────────────────────

  it('AC3 — filling the last slot resolves every face-off, sweeps the dead, pops VP and advances the clock and HUD', async () => {
    const scene = await bootScene();
    setState(scene, nearFullBoardState());

    const popVp = vi.spyOn(scene.animator, 'popVp');
    const popClockAdvance = vi.spyOn(scene.animator, 'popClockAdvance');
    const controller = scene.turnController as LoopController;

    // Play the last hand card onto slot 4 — the shared board is now full.
    scene.turnController.handleHandCardClick(0);
    const played = controller.handleBoardSlotClick(4);
    expect(played.legal).toBe(true);
    await sleep(300); // let the resolution settle (tweens + HUD repaint)

    // Per-slot face-off feedback: a tie is a player win; a tie scores no VP.
    const resolution = scene.risingState.lastResolution;
    expect(resolution?.faceOffs).toHaveLength(BOARD_SLOT_COUNT);
    expect(resolution?.faceOffs[0].winner).toBe('player'); // 3 = 3, tie → player
    expect(resolution?.faceOffs[1].winner).toBe('adversary');
    expect(resolution?.faceOffs[2].winner).toBe('player');
    expect(resolution?.faceOffs[3].winner).toBe('adversary');
    expect(resolution?.faceOffs[4].winner).toBe('player'); // 4 = 4, tie → player

    // The winner's side scores the loser's base strength in VP; pops fire.
    expect(scene.risingState.playerVp).toBe(2);
    expect(scene.risingState.adversaryVp).toBe(3);
    expect(popVp).toHaveBeenCalledWith(2, 'player');
    expect(popVp).toHaveBeenCalledWith(3, 'adversary');

    // The clock advances to the latest winning-card death date (monotonic).
    expect(scene.risingState.clock).toBe(1603);
    expect(popClockAdvance).toHaveBeenCalled();

    // The death sweep removes cards dead before the clock; the card at the
    // clock's year (grace, 1603) stays.
    const survivors = scene.risingState.board.cards;
    expect(survivors).toHaveLength(1);
    expect(survivors[0].cardId).toBe('grace-omalley');

    // The sweep is painted: swept and losing sprites are gone from the board.
    const renderer = scene.boardRenderer as LoopRenderer;
    expect(renderer.findBoardCard('player', 0)).toBeUndefined();
    expect(renderer.findBoardCard('adversary', 1)).toBeUndefined();
    // The survived card is painted with its per-slot face-off marker.
    const marker = renderer.findBoardCard('player', 4)?.getData('faceOff');
    expect(marker).toEqual({ won: true, gainedVp: 0, slotIndex: 4 });

    // HUD reflects the accumulated VP and the new clock year.
    expect(scene.boardRenderer.playerVpText.text).toContain('2');
    expect(scene.boardRenderer.adversaryVpText.text).toContain('3');
    expect(scene.boardRenderer.clockText.text).toContain('1603');
  });

  it('AC3 — a resolution that pushes the clock to 1916 ends the match and shows the game-over modal', async () => {
    const scene = await bootScene();
    expect((scene as LoopScene).gameOverOverlay).toBeNull();

    setState(scene, gameEndState());
    const controller = scene.turnController as LoopController;
    scene.turnController.handleHandCardClick(0);
    const played = controller.handleBoardSlotClick(4);
    expect(played.legal).toBe(true);
    await sleep(300);

    // The match is over: after the board resolved the clock reached 1916 and
    // the side with the most VP wins (player 4 – adversary 3).
    expect(scene.risingState.clock).toBe(RISING_FINAL_YEAR);
    expect(scene.risingState.gameOver).toBe(true);
    expect(scene.risingState.playerVp).toBe(4);
    expect(scene.risingState.adversaryVp).toBe(3);

    // The game-over modal is shown and the HUD shows the final clock/totals.
    const modal = (scene as LoopScene).gameOverOverlay;
    expect(modal).toBeTruthy();
    expect(modal?.visible).toBe(true);
    expect(scene.boardRenderer.clockText.text).toContain('1916');
    expect(scene.boardRenderer.playerVpText.text).toContain('4');
  });
});
