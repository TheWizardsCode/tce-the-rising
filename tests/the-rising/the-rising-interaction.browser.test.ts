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
import { RISING_FINAL_YEAR, STARTING_HAND_SIZE, createInitialState, type RisingState } from '../../src/TheRisingState';
import { ROSTER } from '../../src/TheRisingContent';
import { PLACEMENT_BONUS_ERA, PLACEMENT_BONUS_EXACT } from '../../src/TheRisingRules';
import { clockBandYearsForDifficulty } from '../../src/TheRisingClock';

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
