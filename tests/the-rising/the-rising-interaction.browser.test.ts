/**
 * 1916: The Rising — interaction browser tests (F5, AC1–AC5).
 *
 * Boots the real {@link TheRisingScene} in a headless Phaser browser and
 * exercises the turn controller through its public interaction handlers (and,
 * for the Spirit Row meet, through real DOM pointer events on the canvas).
 *
 * The tests assert observable behaviour on the public state/controllers — the
 * Memory economy, the hand/timeline contents, the UI phase and the undo/redo
 * history — not the shape of the implementation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { waitForScene } from '@core-tests/helpers/waitForScene';
import { SaveLoadStore } from '@core-engine';
import { clearTurnCheckpoint, loadTurnCheckpoint, saveTurnCheckpoint, THERISING_RUN_SLOT } from '../../src/TheRisingSaveLoad';
import { createInitialState, RISING_FINAL_YEAR, RISING_START_YEAR, type RisingState } from '../../src/TheRisingState';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import { PAIR_COUNTER_BONUS, dateRangesOverlap } from '../../src/TheRisingRules';
import { clockBandYearsForDifficulty } from '../../src/TheRisingClock';
import { HAND_SELECTION_LIFT } from '../../src/scenes/TheRisingTurnController';

const EARLIEST = 'diarmait-mac-murchada'; // 1110
const MIDDLE = 'ruaidri-ua-conchobair'; // 1116
const LATEST = 'aoife-mac-murrough'; // 1145
const TARGETS = [EARLIEST, MIDDLE, LATEST] as const;

function spiritById(id: string) {
  const spirit = ROSTER.spirits.find((candidate) => candidate.id === id);
  if (!spirit) throw new Error(`Unknown spirit ${id}`);
  return spirit;
}

/** A small controllable state: 5 Memory, a 3-spirit row/target, low Insight bar. */
function sessionState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      seed: 'f5-interaction',
      difficulty: 'normal',
      memory: 5,
      insightTarget: 5,
      rowSpiritIds: [...TARGETS],
      targetSpiritIds: [...TARGETS],
    }),
    ...overrides,
  };
}

describe('TheRisingScene interaction (F5)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    // Keep the shared run checkpoint isolated between tests.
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

  /**
   * Reload the scene as a returning player would: destroy the running game and
   * its container, then boot a fresh scene against the same persisted save
   * storage. The checkpoint survives because it lives in the store, not the
   * scene (the reloaded scene must offer it during `create()`).
   */
  async function reloadScene(): Promise<TheRisingScene> {
    if (game) {
      game.destroy(true, false);
      game = null;
    }
    const container = document.getElementById('game-container');
    if (container) container.remove();
    return bootScene();
  }

  /** Dispatch a native DOM click (mousedown + mouseup) at scene coordinates. */
  async function dispatchClick(scene: TheRisingScene, sceneX: number, sceneY: number): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    expect(canvas).toBeTruthy();
    const rect = canvas.getBoundingClientRect();
    const clientX = rect.left + (sceneX / scene.scale.width) * rect.width;
    const clientY = rect.top + (sceneY / scene.scale.height) * rect.height;

    canvas.dispatchEvent(new MouseEvent('mousedown', {
      clientX, clientY, bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(new MouseEvent('mouseup', {
      clientX, clientY, bubbles: true, cancelable: true, view: window, button: 0,
    }));
    await new Promise((resolve) => setTimeout(resolve, 30));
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

  /** Pause the test for `ms` so Phaser can process input/animation frames. */
  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** The visible overlay text with the given label, or null. */
  function overlayText(scene: TheRisingScene, label: string): Phaser.GameObjects.Text | null {
    for (const child of scene.children.list) {
      const text = child as Phaser.GameObjects.Text;
      if (text && typeof text.text === 'string' && text.text === label) return text;
    }
    return null;
  }

  /** Poll for an overlay label to appear after the asynchronous resume check. */
  async function waitForOverlay(
    scene: TheRisingScene,
    label: string,
    timeoutMs = 2000,
  ): Promise<Phaser.GameObjects.Text> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = overlayText(scene, label);
      if (found) return found;
      await sleep(50);
    }
    throw new Error(`Resume overlay "${label}" never appeared`);
  }

  // ── AC1: Spirit Row interaction ─────────────────────────

  it('AC1 — clicking an affordable Spirit Row card spends Memory and opens the conversation', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());

    const result = scene.turnController.handleMarketCardClick(0);

    expect(result.legal).toBe(true);
    expect(scene.risingState.memory).toBe(4);
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.spiritRow).not.toContain(EARLIEST);
    // The conversation overlay is open and the UI is in conversing mode.
    expect(scene.turnController.conversation).not.toBeNull();
    expect(scene.turnController.uiPhase).toBe('conversing');
    expect(scene.risingState.phase).toBe('conversing');
  });

  it('AC1 — the Spirit Row click is wired to real pointer events', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());

    const centre = scene.boardRenderer.marketView.getCardCenters()[0];
    expect(centre).toBeTruthy();
    await dispatchClick(scene, centre.x, centre.y);

    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.memory).toBe(4);
    expect(scene.turnController.conversation).not.toBeNull();
  });

  it('AC1 — an unaffordable meet is rejected with illegal-move feedback', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ memory: 0 }));
    const reject = vi.spyOn(scene.animator, 'rejectPlacement');

    const result = scene.turnController.handleMarketCardClick(0);

    expect(result.legal).toBe(false);
    expect(scene.risingState.memory).toBe(0);
    expect(scene.risingState.hand).toHaveLength(0);
    expect(scene.risingState.spiritRow).toContain(EARLIEST);
    expect(scene.turnController.conversation).toBeNull();
    expect(reject).toHaveBeenCalled();
  });

  // ── AC2: Hand interaction ───────────────────────────────

  it('AC2 — clicking a hand card selects it and switches to placing mode', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST], spiritRow: [MIDDLE, LATEST], phase: 'placing', activeSpiritId: EARLIEST }));

    const result = scene.turnController.handleHandCardClick(0);

    expect(result.legal).toBe(true);
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.turnController.uiPhase).toBe('placing');
    expect(scene.boardRenderer.handView.getSelected()).toBe(0);
    expect(scene.boardRenderer.handView.getSelectionLift()).toBe(HAND_SELECTION_LIFT);
  });

  // ── AC3: Timeline placement ─────────────────────────────

  it('AC3 — a legal placement awards Insight, holds the clock and commits the card', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST], spiritRow: [MIDDLE, LATEST], phase: 'placing', activeSpiritId: EARLIEST, insight: 0 });
    setState(scene, state);

    scene.turnController.handleHandCardClick(0);
    const clockBefore = scene.risingState.clock;
    const result = scene.turnController.handleTimelineSlotClick(0);

    expect(result.legal).toBe(true);
    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
    expect(scene.risingState.insight).toBeGreaterThan(0);
    expect(scene.risingState.clock).toBe(clockBefore);
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC3 — an illegal placement is rejected and leaves the timeline untouched', async () => {
    const scene = await bootScene();
    const withLatest = sessionState({
      hand: [EARLIEST],
      spiritRow: [MIDDLE, LATEST],
      phase: 'placing',
      activeSpiritId: EARLIEST,
      timeline: [{ spiritId: LATEST, eraId: 'norman-lordship', year: 1145, slotIndex: 0 }],
      placedSpiritIds: [LATEST],
    });
    setState(scene, withLatest);
    const reject = vi.spyOn(scene.animator, 'rejectPlacement');

    scene.turnController.handleHandCardClick(0);
    // EARLIEST (1110) cannot be placed *after* LATEST (1145): slot 1 breaks order.
    const result = scene.turnController.handleTimelineSlotClick(1);

    expect(result.legal).toBe(false);
    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([LATEST]);
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(reject).toHaveBeenCalled();
  });

  // ── AC4: Drag-and-drop buy-and-place ────────────────────

  it('AC4 — a real drag from the Spirit Row onto a slot buys and places the card', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ memory: 5 }));

    const card = scene.boardRenderer.marketView.getCardCenters()[0];
    const slot = scene.boardRenderer.timelineView.getInsertionPosition(0);
    await simulateDrag(scene, card.x, card.y, slot.x, slot.y);

    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
    expect(scene.risingState.memory).toBe(4);
  });

  it('AC4 — a real drag from the hand onto a slot places the card', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({
      hand: [EARLIEST],
      spiritRow: [MIDDLE, LATEST],
      phase: 'placing',
      activeSpiritId: EARLIEST,
    }));

    const card = scene.boardRenderer.handView.getCardCenters()[0];
    const slot = scene.boardRenderer.timelineView.getInsertionPosition(0);
    await simulateDrag(scene, card.x, card.y, slot.x, slot.y);

    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
  });

  it('AC4 — dragging a Spirit Row card onto a slot buys and places it at the same price', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ memory: 5 }));

    const result = scene.turnController.handleMarketDrop(EARLIEST, 0);

    expect(result.legal).toBe(true);
    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
    // Identical economy to the click path: one Memory to meet.
    expect(scene.risingState.memory).toBe(4);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
  });

  it('AC4 — the drag path is not cheaper than the click path', async () => {
    const scene = await bootScene();

    // Click path: meet (1 Memory) + conversation + placement.
    setState(scene, sessionState({ memory: 5 }));
    scene.turnController.handleMarketCardClick(0);
    scene.turnController.handleConversationChoice(0);
    scene.turnController.closeConversation(true);
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleTimelineSlotClick(0);
    const clickCost = 5 - scene.risingState.memory;

    // Drag path: meet + place in one gesture, from a fresh session.
    setState(scene, sessionState({ memory: 5 }));
    scene.turnController.handleMarketDrop(EARLIEST, 0);
    const dragCost = 5 - scene.risingState.memory;

    expect(clickCost).toBe(1);
    expect(dragCost).toBe(clickCost);
  });

  // ── AC5: Undo / redo ────────────────────────────────────

  it('AC5 — undo returns the placed card to hand and redo reinstates it', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST], spiritRow: [MIDDLE, LATEST], phase: 'placing', activeSpiritId: EARLIEST }));

    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleTimelineSlotClick(0);
    const placed = scene.risingState;
    expect(placed.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);

    expect(scene.turnController.undoRedo.canUndo()).toBe(true);
    expect(scene.turnController.undo()).toBe(true);

    expect(scene.risingState.timeline).toHaveLength(0);
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.clock).toBe(RISING_START_YEAR);

    expect(scene.turnController.undoRedo.canRedo()).toBe(true);
    expect(scene.turnController.redo()).toBe(true);

    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
  });

  // ── Timeline slot placeholders (RISE-0MV2T1G9P004DOYF) ──

  /** A timeline entry for a spirit at the given slot. */
  function placementFor(id: string, slotIndex: number) {
    const spirit = spiritById(id);
    return { spiritId: id, eraId: spirit.eraId, year: spirit.dateRange.from, slotIndex };
  }

  /** The insertion indices the renderer currently marks as valid drops. */
  function highlightedSlots(scene: TheRisingScene): number[] {
    return scene.boardRenderer
      .getTimelineSlots()
      .map((slot, index) => (slot.getData('validDrop') === true ? index : -1))
      .filter((index) => index >= 0);
  }

  it('renders one visible slot placeholder per insertion position (n + 1)', async () => {
    const scene = await bootScene();

    setState(scene, sessionState());
    expect(scene.boardRenderer.getTimelineSlots()).toHaveLength(1);

    const timeline = TARGETS.map((id, index) => placementFor(id, index));
    setState(scene, sessionState({
      timeline,
      placedSpiritIds: [...TARGETS],
      hand: [],
      spiritRow: [],
    }));

    const slots = scene.boardRenderer.getTimelineSlots();
    expect(slots).toHaveLength(timeline.length + 1);
    for (const slot of slots) {
      expect(slot.visible).toBe(true);
      expect(slot.alpha).toBeGreaterThan(0);
      expect(slot.strokeAlpha).toBeGreaterThan(0);
      expect(slot.width).toBeGreaterThan(0);
      expect(slot.height).toBeGreaterThan(0);
    }
  });

  it('centres each slot placeholder on its timeline insertion position', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({
      timeline: [placementFor(EARLIEST, 0), placementFor(MIDDLE, 1)],
      placedSpiritIds: [EARLIEST, MIDDLE],
      hand: [],
      spiritRow: [LATEST],
    }));

    const view = scene.boardRenderer.timelineView;
    const slots = scene.boardRenderer.getTimelineSlots();
    expect(slots).toHaveLength(3);
    slots.forEach((slot, index) => {
      const expected = view.getInsertionPosition(index);
      expect(Math.abs(slot.x - expected.x)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(slot.y - expected.y)).toBeLessThanOrEqual(0.5);
    });
  });

  it('re-derives the slots after a placement with no stale placeholders', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({
      hand: [EARLIEST],
      spiritRow: [MIDDLE, LATEST],
      phase: 'placing',
      activeSpiritId: EARLIEST,
    }));

    const before = scene.boardRenderer.getTimelineSlots();
    expect(before).toHaveLength(1);
    const stale = before[0];

    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.handleTimelineSlotClick(0).legal).toBe(true);

    const after = scene.boardRenderer.getTimelineSlots();
    expect(after).toHaveLength(2);
    expect(after).not.toContain(stale);
    expect(scene.children.exists(stale)).toBe(false);

    const view = scene.boardRenderer.timelineView;
    after.forEach((slot, index) => {
      const expected = view.getInsertionPosition(index);
      expect(Math.abs(slot.x - expected.x)).toBeLessThanOrEqual(0.5);
    });
  });

  it('still places a hand card when the visible slot itself is clicked', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({
      hand: [EARLIEST],
      spiritRow: [MIDDLE, LATEST],
      phase: 'placing',
      activeSpiritId: EARLIEST,
    }));
    scene.turnController.handleHandCardClick(0);

    const slot = scene.boardRenderer.getTimelineSlots()[0];
    expect(slot).toBeTruthy();
    await dispatchClick(scene, slot.x, slot.y);

    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
  });

  it('highlights exactly the legal slots during a drag and clears them on drag-end', async () => {
    const scene = await bootScene();
    // LATEST (1145) is already placed, so EARLIEST (1110) may only insert first.
    setState(scene, sessionState({
      hand: [EARLIEST],
      spiritRow: [MIDDLE, LATEST],
      phase: 'placing',
      activeSpiritId: EARLIEST,
      timeline: [placementFor(LATEST, 0)],
      placedSpiritIds: [LATEST],
    }));

    const expected = scene.turnController.getValidDropSlots({
      kind: 'hand',
      handIndex: 0,
      spiritId: EARLIEST,
    });
    expect(expected).toEqual([0]);

    const card = scene.boardRenderer.handView.getCardCenters()[0];
    dispatchMouse(scene, 'mousedown', card.x, card.y);
    await sleep(30);
    dispatchMouse(scene, 'mousemove', card.x + 8, card.y);
    await sleep(60);

    expect(highlightedSlots(scene)).toEqual(expected);

    // Release away from any slot: the drag ends with no placement and the
    // highlight clears.
    dispatchMouse(scene, 'mousemove', 10, 10);
    await sleep(30);
    dispatchMouse(scene, 'mouseup', 10, 10);
    await sleep(250);

    expect(highlightedSlots(scene)).toEqual([]);
    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([LATEST]);
  });

  it('highlights the Spirit Row legal slots and clears them after a drop', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({
      memory: 5,
      timeline: [placementFor(LATEST, 0)],
      placedSpiritIds: [LATEST],
    }));

    const expected = scene.turnController.getValidDropSlots({
      kind: 'market',
      marketIndex: 0,
      spiritId: EARLIEST,
    });
    expect(expected).toEqual([0]);

    const card = scene.boardRenderer.marketView.getCardCenters()[0];
    dispatchMouse(scene, 'mousedown', card.x, card.y);
    await sleep(30);
    dispatchMouse(scene, 'mousemove', card.x + 8, card.y);
    await sleep(60);

    expect(highlightedSlots(scene)).toEqual(expected);

    const target = scene.boardRenderer.timelineView.getInsertionPosition(0);
    dispatchMouse(scene, 'mousemove', target.x, target.y);
    await sleep(60);
    dispatchMouse(scene, 'mouseup', target.x, target.y);
    await sleep(250);

    expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST, LATEST]);
    expect(highlightedSlots(scene)).toEqual([]);
  });

  // ── Conversation flow ───────────────────────────────────

  it('a conversation choice awards Insight and exposes the testimony before placing', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    scene.turnController.handleMarketCardClick(0);
    const spirit = spiritById(EARLIEST);

    const insightBefore = scene.risingState.insight;
    const result = scene.turnController.handleConversationChoice(0);

    expect(result.legal).toBe(true);
    expect(scene.risingState.phase).toBe('placing');
    expect(scene.risingState.insight).toBe(insightBefore + 1);
    expect(scene.turnController.conversation?.testimony).not.toBeNull();
    expect(scene.turnController.conversation?.testimony?.answer).toBe(
      spirit.testimonies[scene.risingState.activeTestimonyIndex ?? 0].answer,
    );

    scene.turnController.closeConversation(true);
    expect(scene.turnController.conversation).toBeNull();
    expect(scene.turnController.uiPhase).toBe('placing');
  });

  it('cancelling a conversation refunds Memory and returns the spirit to the row', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    scene.turnController.handleMarketCardClick(0);
    expect(scene.risingState.memory).toBe(4);

    scene.turnController.cancelConversation();

    expect(scene.risingState.memory).toBe(5);
    expect(scene.risingState.spiritRow).toContain(EARLIEST);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(scene.turnController.conversation).toBeNull();
    expect(scene.turnController.uiPhase).toBe('idle');
  });

  // ── F5: Adversary transcript wiring ─────────────────────

  const ADVERSARY = ADVERSARIES.find((card) => card.id === 'henry-ii')!;
  const COUNTER_SPIRIT = ROSTER.spirits.find(
    (spirit) => spirit.id === ADVERSARY.counterSpiritId,
  )!;
  const WRONG_SPIRIT = ROSTER.spirits.find(
    (spirit) =>
      spirit.id !== ADVERSARY.counterSpiritId &&
      !dateRangesOverlap(spirit.dateRange, ADVERSARY.dateRange),
  )!;

  it('F5 AC3 — records the adversary play, the counter and both VP awards', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [COUNTER_SPIRIT.id], adversaryDeck: [ADVERSARY.id] }));

    const started = scene.turnController.startAdversaryTurn();
    expect(started.result.legal).toBe(true);
    const responded = scene.turnController.counterAdversary(COUNTER_SPIRIT.id);
    expect(responded.result.legal).toBe(true);

    const events = scene.transcriptRecorder.getTranscript().events;
    expect(events.map((event) => event.type)).toEqual([
      'adversary-played',
      'vp-awarded',
      'counter',
      'vp-awarded',
      'clock-advanced',
    ]);
    expect(events[0]).toMatchObject({
      type: 'adversary-played',
      adversaryId: ADVERSARY.id,
      strength: ADVERSARY.strength,
      adversaryTimelineSize: 1,
    });
    expect(events[2]).toMatchObject({
      type: 'counter',
      spiritId: COUNTER_SPIRIT.id,
      matchKind: 'exact-pair',
      playerVpAwarded: ADVERSARY.strength + PAIR_COUNTER_BONUS,
    });
    expect(scene.risingState.playerVp).toBe(ADVERSARY.strength + PAIR_COUNTER_BONUS);
  });

  it('F5 AC3 — records a wrong play and the adversary VP award', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [WRONG_SPIRIT.id], adversaryDeck: [ADVERSARY.id] }));

    scene.turnController.startAdversaryTurn();
    const responded = scene.turnController.counterAdversary(WRONG_SPIRIT.id);
    expect(responded.result.legal).toBe(true);
    expect(responded.resolution?.kind).toBe('no-match');

    const events = scene.transcriptRecorder.getTranscript().events;
    expect(events.map((event) => event.type)).toEqual([
      'adversary-played',
      'vp-awarded',
      'wrong-play',
      'vp-awarded',
      'clock-advanced',
    ]);
    expect(events[2]).toMatchObject({
      type: 'wrong-play',
      spiritId: WRONG_SPIRIT.id,
      discardedToClouded: true,
    });
    expect(scene.risingState.cloudedSpiritIds).toContain(WRONG_SPIRIT.id);
  });

  // ── F1/F3: Round-loop acceptance specs (RISE-0MV5DTR5F0057W3O) ────────
  //
  // The producer's round model (interview Q1-B) is:
  //   spirit turn (no clock) → the adversary plays automatically →
  //   the player counters/declines → the clock advances once, round ends.
  //
  // F2 delivered AC1 (auto-start), AC2 (clock relocation) and AC5 (VP-race
  // end); F3 delivered the per-card interaction AC3 (drag-to-counter) and
  // AC4 (click-to-decline), so every spec here now exercises shipped
  // behaviour. F4 retired the legacy `evaluateOutcome` path and moved the
  // transcript's game-end record onto the VP race outcome.

  describe('round loop', () => {
    const BAND = clockBandYearsForDifficulty('normal');

    it('AC1 — completing a spirit turn auto-starts the adversary turn before any response', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        adversaryDeck: [ADVERSARY.id],
      }));

      scene.turnController.handleHandCardClick(0);
      const placed = scene.turnController.handleTimelineSlotClick(0);
      expect(placed.legal).toBe(true);

      // The adversary plays its next card automatically, before the player
      // responds: its row grows and its victory-point total rises.
      expect(scene.risingState.adversaryRow).toEqual([ADVERSARY.id]);
      expect(scene.risingState.adversaryVp).toBe(ADVERSARY.strength);
      expect(scene.risingState.phase).toBe('adversary-turn');
      expect(scene.risingState.activeAdversaryId).toBe(ADVERSARY.id);
    });

    it('AC2 — placement holds the clock; the adversary response advances it one decade-band', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        adversaryDeck: [ADVERSARY.id],
      }));

      const clockBefore = scene.risingState.clock;
      scene.turnController.handleHandCardClick(0);
      scene.turnController.handleTimelineSlotClick(0);

      // The spirit turn itself does not move the Rising clock.
      expect(scene.risingState.clock).toBe(clockBefore);
      expect(scene.risingState.phase).toBe('adversary-turn');

      // The adversary response closes the round and advances the clock once.
      const response = scene.turnController.declineAdversary();
      expect(response.result.legal).toBe(true);
      expect(scene.risingState.clock).toBe(clockBefore + BAND);
      expect(scene.risingState.phase).toBe('idle');
    });

    it('AC3 — dropping a hand spirit on the adversary row counters and moves both VP totals', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [COUNTER_SPIRIT.id],
        adversaryDeck: [ADVERSARY.id],
      }));

      const playerBefore = scene.risingState.playerVp;
      scene.turnController.startAdversaryTurn();
      const adversaryAfterPlay = scene.risingState.adversaryVp;
      expect(adversaryAfterPlay).toBe(ADVERSARY.strength);
      expect(scene.risingState.phase).toBe('adversary-turn');

      const sprite = scene.boardRenderer.findAdversarySprite(ADVERSARY.id);
      expect(sprite).toBeTruthy();
      const card = scene.boardRenderer.handView.getCardCenters()[0];
      await simulateDrag(scene, card.x, card.y, sprite!.x, sprite!.y);

      // The counter consumes the hand spirit and awards the player victory
      // points; the adversary keeps the points it scored for its own play.
      expect(scene.risingState.hand).not.toContain(COUNTER_SPIRIT.id);
      expect(scene.risingState.playerVp).toBe(ADVERSARY.strength + PAIR_COUNTER_BONUS);
      expect(scene.risingState.playerVp).toBeGreaterThan(playerBefore);
      expect(scene.risingState.adversaryVp).toBe(adversaryAfterPlay);
      expect(scene.risingState.phase).toBe('idle');
    });

    it('AC4 — declining the adversary card ends the round with the clock advanced and no VP change', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({ adversaryDeck: [ADVERSARY.id] }));
      scene.turnController.startAdversaryTurn();

      const clockBefore = scene.risingState.clock;
      const playerBefore = scene.risingState.playerVp;
      const adversaryBefore = scene.risingState.adversaryVp;

      const sprite = scene.boardRenderer.findAdversarySprite(ADVERSARY.id);
      expect(sprite).toBeTruthy();
      await dispatchClick(scene, sprite!.x, sprite!.y);

      expect(scene.risingState.phase).toBe('idle');
      expect(scene.risingState.clock).toBe(clockBefore + BAND);
      expect(scene.risingState.playerVp).toBe(playerBefore);
      expect(scene.risingState.adversaryVp).toBe(adversaryBefore);
    });

    it('AC5 — a full interactive round drives the VP race to an end at 1916', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        adversaryDeck: [ADVERSARY.id],
        clock: RISING_FINAL_YEAR - BAND,
        playerVp: 5,
        adversaryVp: 1,
      }));

      const clockBefore = scene.risingState.clock;
      scene.turnController.handleHandCardClick(0);
      scene.turnController.handleTimelineSlotClick(0);

      // The spirit turn holds the clock; the round ends on the adversary
      // response, which expires the clock and finalises the VP race.
      expect(scene.risingState.clock).toBe(clockBefore);
      scene.turnController.declineAdversary();

      expect(scene.risingState.clock).toBe(RISING_FINAL_YEAR);
      const transcript = scene.transcriptRecorder.getTranscript();
      expect(transcript.results).not.toBeNull();
      expect(transcript.results?.outcome).toBe('won');
      expect(transcript.events[transcript.events.length - 1]?.type).toBe('game-end');
    });
  });

  // ── F3: Per-card counter / decline interaction (RISE-0MV5DTS3H009L4Y0) ──

  describe('per-card counter/decline interaction (F3)', () => {
    /** A session in the adversary-turn phase with the given hand. */
    function adversaryTurnState(
      hand: readonly string[],
      overrides: Partial<RisingState> = {},
    ): RisingState {
      return sessionState({
        hand: [...hand],
        spiritRow: [MIDDLE, LATEST],
        adversaryTimeline: [ADVERSARY.id],
        adversaryRow: [ADVERSARY.id],
        activeAdversaryId: ADVERSARY.id,
        phase: 'adversary-turn',
        adversaryDeck: [],
        ...overrides,
      });
    }

    it('highlights the active adversary card while a hand spirit is dragged, then clears it', async () => {
      const scene = await bootScene();
      setState(scene, adversaryTurnState([COUNTER_SPIRIT.id]));

      expect(scene.boardRenderer.getAdversaryTargetHighlight()).toBeNull();

      const card = scene.boardRenderer.handView.getCardCenters()[0];
      dispatchMouse(scene, 'mousedown', card.x, card.y);
      await sleep(30);
      dispatchMouse(scene, 'mousemove', card.x + 8, card.y);
      await sleep(60);

      const highlight = scene.boardRenderer.getAdversaryTargetHighlight();
      expect(highlight).not.toBeNull();
      expect(highlight?.getData('validDrop')).toBe(true);

      // Release away from every target: the highlight clears.
      dispatchMouse(scene, 'mousemove', 10, 10);
      await sleep(30);
      dispatchMouse(scene, 'mouseup', 10, 10);
      await sleep(250);

      expect(scene.boardRenderer.getAdversaryTargetHighlight()).toBeNull();
    });

    it('does not highlight the adversary target for a Spirit Row card', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        memory: 5,
        adversaryTimeline: [ADVERSARY.id],
        adversaryRow: [ADVERSARY.id],
        activeAdversaryId: ADVERSARY.id,
        phase: 'adversary-turn',
      }));

      expect(scene.turnController.canCounterAdversary({
        kind: 'market', marketIndex: 0, spiritId: EARLIEST,
      })).toBe(false);

      const card = scene.boardRenderer.marketView.getCardCenters()[0];
      dispatchMouse(scene, 'mousedown', card.x, card.y);
      await sleep(30);
      dispatchMouse(scene, 'mousemove', card.x + 8, card.y);
      await sleep(60);

      expect(scene.boardRenderer.getAdversaryTargetHighlight()).toBeNull();

      dispatchMouse(scene, 'mouseup', card.x, card.y);
      await sleep(250);
    });

    it('counters a wrong play dropped on the adversary card, discarding it to the Clouded pile', async () => {
      const scene = await bootScene();
      setState(scene, adversaryTurnState([WRONG_SPIRIT.id]));

      const sprite = scene.boardRenderer.findAdversarySprite(ADVERSARY.id);
      expect(sprite).toBeTruthy();
      const card = scene.boardRenderer.handView.getCardCenters()[0];
      await simulateDrag(scene, card.x, card.y, sprite!.x, sprite!.y);

      expect(scene.risingState.hand).not.toContain(WRONG_SPIRIT.id);
      expect(scene.risingState.cloudedSpiritIds).toContain(WRONG_SPIRIT.id);
      expect(scene.risingState.adversaryVp).toBeGreaterThan(0);
      expect(scene.risingState.phase).toBe('idle');
    });

    it('rejects a dropped spirit that is not in hand with container-safe feedback', async () => {
      const scene = await bootScene();
      setState(scene, adversaryTurnState([COUNTER_SPIRIT.id]));
      const reject = vi.spyOn(scene.animator, 'rejectPlacement');

      const result = scene.turnController.handleAdversaryDrop(EARLIEST);

      expect(result.result.legal).toBe(false);
      expect(reject).toHaveBeenCalled();
      expect(scene.risingState.hand).toContain(COUNTER_SPIRIT.id);
      expect(scene.risingState.playerVp).toBe(0);
      expect(scene.risingState.phase).toBe('adversary-turn');
    });

    it('leaves the adversary target inactive outside the adversary-turn phase', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [COUNTER_SPIRIT.id],
        spiritRow: [MIDDLE, LATEST],
        adversaryTimeline: [ADVERSARY.id],
        adversaryRow: [ADVERSARY.id],
        activeAdversaryId: ADVERSARY.id,
        phase: 'idle',
        adversaryDeck: [],
      }));
      const reject = vi.spyOn(scene.animator, 'rejectPlacement');

      const sprite = scene.boardRenderer.findAdversarySprite(ADVERSARY.id);
      expect(sprite).toBeTruthy();
      const card = scene.boardRenderer.handView.getCardCenters()[0];
      await simulateDrag(scene, card.x, card.y, sprite!.x, sprite!.y);

      // No counter: the spirit is still in hand, no VP moved, the round is
      // still open and the illegal drop was rejected with feedback.
      expect(scene.risingState.hand).toContain(COUNTER_SPIRIT.id);
      expect(scene.risingState.playerVp).toBe(0);
      expect(scene.risingState.clock).toBe(RISING_START_YEAR);
      expect(scene.risingState.phase).toBe('idle');
      expect(reject).toHaveBeenCalled();
    });

    it('ignores a click on an adversary card that is not the active one', async () => {
      const scene = await bootScene();
      setState(scene, adversaryTurnState([COUNTER_SPIRIT.id]));
      const clockBefore = scene.risingState.clock;

      const result = scene.turnController.handleAdversaryCardClick('some-other-adversary');

      expect(result.legal).toBe(false);
      expect(scene.risingState.clock).toBe(clockBefore);
      expect(scene.risingState.phase).toBe('adversary-turn');
    });
  });

  // ── F2: Round loop and clock relocation (RISE-0MV5DTRN60016X1W) ──

  describe('round loop and clock relocation (F2)', () => {
    const ADVERSARY = ADVERSARIES.find((card) => card.id === 'henry-ii')!;

    /** A normal session staged for a single placement with a one-card deck. */
    function stagedRound(overrides: Partial<RisingState> = {}): RisingState {
      return sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        adversaryDeck: [ADVERSARY.id],
        ...overrides,
      });
    }

    it('F2 — a placement holds the clock and its undo never rewinds it', async () => {
      const scene = await bootScene();
      setState(scene, stagedRound());

      const clockBefore = scene.risingState.clock;
      scene.turnController.handleHandCardClick(0);
      expect(scene.turnController.handleTimelineSlotClick(0).legal).toBe(true);

      // The placement committed but the clock has not moved.
      expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
      expect(scene.risingState.clock).toBe(clockBefore);

      // Undo reverses the placement only; the clock is untouched.
      expect(scene.turnController.undo()).toBe(true);
      expect(scene.risingState.timeline).toHaveLength(0);
      expect(scene.risingState.clock).toBe(clockBefore);

      // Redo reinstates the placement; the clock still has not moved.
      expect(scene.turnController.redo()).toBe(true);
      expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
      expect(scene.risingState.clock).toBe(clockBefore);
    });

    it('F2 — the checkpoint autosave fires on every settle and lands on the run slot', async () => {
      const scene = await bootScene();
      const save = vi
        .spyOn(scene.saveStore, 'saveRunCheckpoint')
        .mockResolvedValue(undefined);
      setState(scene, stagedRound());

      scene.turnController.handleHandCardClick(0);
      scene.turnController.handleTimelineSlotClick(0);
      // The spirit placement settles and autosaves (AC1); the adversary turn
      // then auto-starts and autosaves again on the same slot.
      expect(save.mock.calls.length).toBeGreaterThanOrEqual(1);

      const response = scene.turnController.declineAdversary();
      expect(response.result.legal).toBe(true);
      // The response settles the round and autosaves once more (AC1/AC2).
      expect(save.mock.calls.length).toBeGreaterThanOrEqual(2);
      for (const call of save.mock.calls) {
        expect(call[1]).toBe(THERISING_RUN_SLOT);
      }
    });

    it('F2 — the round loop starts the adversary turn exactly once per round', async () => {
      const scene = await bootScene();
      setState(scene, stagedRound());

      scene.turnController.handleHandCardClick(0);
      scene.turnController.handleTimelineSlotClick(0);

      expect(scene.risingState.phase).toBe('adversary-turn');
      expect(scene.risingState.adversaryTimeline).toEqual([ADVERSARY.id]);

      // A second start is illegal from the adversary-turn phase, so the round
      // does not gain another adversary card.
      const again = scene.turnController.startAdversaryTurn();
      expect(again.result.legal).toBe(false);
      expect(scene.risingState.adversaryTimeline).toEqual([ADVERSARY.id]);
    });

    it('F2 — the round loop is skipped when the adversary deck is exhausted', async () => {
      const scene = await bootScene();
      setState(scene, stagedRound({ adversaryDeck: [] }));

      scene.turnController.handleHandCardClick(0);
      scene.turnController.handleTimelineSlotClick(0);

      // The spirit turn still settles, but no adversary turn starts.
      expect(scene.risingState.phase).toBe('idle');
      expect(scene.risingState.adversaryTimeline).toEqual([]);
      expect(scene.risingState.adversaryVp).toBe(0);
    });

    it('F2 — the round loop is skipped in replay mode', async () => {
      const scene = await bootScene();
      (scene as unknown as { replayMode: boolean }).replayMode = true;
      setState(scene, stagedRound());

      scene.turnController.handleHandCardClick(0);
      scene.turnController.handleTimelineSlotClick(0);

      expect(scene.risingState.phase).toBe('idle');
      expect(scene.risingState.adversaryTimeline).toEqual([]);
    });
  });

  // ── F5: End-to-end VP race (RISE-0MV5DTT0T0064FGR) ─────────
  //
  // One browser test drives a full interactive round from the Spirit Row
  // (spirit turn → automatic adversary play → response) and then scripts the
  // remaining rounds to 1916, asserting the VP-race end and the recorded
  // transcript. This is the F5 end-to-end verification of the interactive
  // round model (interview Q1-B).

  describe('end-to-end VP race (F5)', () => {
    const BAND = clockBandYearsForDifficulty('normal');

    // The normal-difficulty band reaches 1916 in ten rounds: nine rounds of
    // 75 years (675) plus the last band clamp the clock from 1169 to 1916.
    const RACE_ADVERSARIES = ADVERSARIES.slice(0, 10);
    /** Every roster spirit in chronological order (era chapters, oldest first). */
    const CHRONOLOGICAL_SPIRITS = ROSTER.eras.flatMap((era) => era.spiritIds);
    /** The counter spirits the scripted race spends — never also placed. */
    const RACE_COUNTER_SPIRITS = new Set(
      RACE_ADVERSARIES.map((adversary) => adversary.counterSpiritId),
    );
    /** Chronological placement spirits, distinct from every counter spirit spent. */
    const RACE_PLACEMENT_SPIRITS = CHRONOLOGICAL_SPIRITS.filter(
      (id) => !RACE_COUNTER_SPIRITS.has(id),
    ).slice(0, RACE_ADVERSARIES.length);

    it('AC3/AC5 — an interactive round and a scripted race to 1916 record the VP-race end', async () => {
      const scene = await bootScene();
      // A full race deck so every scripted placement auto-starts the next
      // adversary turn (the round loop is skipped on an exhausted deck).
      setState(scene, sessionState({
        memory: 5,
        adversaryDeck: RACE_ADVERSARIES.map((adversary) => adversary.id),
      }));

      // ── Phase 1: a full interactive round from the Spirit Row ──
      const firstAdversary = RACE_ADVERSARIES[0];
      expect(scene.turnController.handleMarketCardClick(0).legal).toBe(true);
      expect(scene.turnController.handleConversationChoice(0).legal).toBe(true);
      scene.turnController.closeConversation(true);
      scene.turnController.handleHandCardClick(0);

      const roundStartClock = scene.risingState.clock;
      expect(scene.turnController.handleTimelineSlotClick(0).legal).toBe(true);

      // The spirit turn holds the clock; the adversary plays automatically
      // before any player response.
      expect(scene.risingState.clock).toBe(roundStartClock);
      expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
      expect(scene.risingState.phase).toBe('adversary-turn');
      expect(scene.risingState.adversaryTimeline).toEqual([firstAdversary.id]);
      expect(scene.risingState.adversaryVp).toBe(firstAdversary.strength);

      // Respond by declining through the real adversary-card pointer target.
      const sprite = scene.boardRenderer.findAdversarySprite(firstAdversary.id);
      expect(sprite).toBeTruthy();
      await dispatchClick(scene, sprite!.x, sprite!.y);

      expect(scene.risingState.phase).toBe('idle');
      expect(scene.risingState.clock).toBe(roundStartClock + BAND);

      // ── Phase 2: script the remaining rounds to 1916 ──
      for (let round = 1; round < RACE_ADVERSARIES.length; round += 1) {
        const adversary = RACE_ADVERSARIES[round];
        const placement = RACE_PLACEMENT_SPIRITS[round - 1];
        const counter = adversary.counterSpiritId;
        const current = scene.risingState;

        // Stage the round: one spirit to place, plus the paired counter spirit.
        setState(scene, {
          ...current,
          hand: [placement, counter],
          spiritRow: [],
          phase: 'placing',
          activeSpiritId: placement,
        });

        expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
        expect(
          scene.turnController.handleTimelineSlotClick(current.timeline.length).legal,
        ).toBe(true);

        // The adversary turn auto-started before the response; counter it with
        // the canonical pair so the player banks the pair bonus.
        expect(scene.risingState.phase).toBe('adversary-turn');
        expect(scene.risingState.adversaryTimeline[round]).toBe(adversary.id);
        const countered = scene.turnController.counterAdversary(counter);
        expect(countered.result.legal).toBe(true);
        expect(countered.resolution?.kind).toBe('exact-pair');
        expect(scene.risingState.phase).toBe('idle');
      }

      // ── The VP race ends at 1916 and the transcript records it ──
      expect(scene.risingState.clock).toBe(RISING_FINAL_YEAR);
      expect(scene.risingState.playerVp).toBeGreaterThan(scene.risingState.adversaryVp);

      const transcript = scene.transcriptRecorder.getTranscript();
      const events = transcript.events;
      expect(events[events.length - 1]).toMatchObject({
        type: 'game-end',
        outcome: 'won',
        clock: RISING_FINAL_YEAR,
        playerVp: scene.risingState.playerVp,
        adversaryVp: scene.risingState.adversaryVp,
      });
      expect(events.filter((event) => event.type === 'adversary-played')).toHaveLength(
        RACE_ADVERSARIES.length,
      );
      expect(events.filter((event) => event.type === 'counter')).toHaveLength(
        RACE_ADVERSARIES.length - 1,
      );
      expect(events.filter((event) => event.type === 'clock-advanced')).toHaveLength(
        RACE_ADVERSARIES.length,
      );
      expect(events.filter((event) => event.type === 'game-end')).toHaveLength(1);
      expect(transcript.results).toMatchObject({
        outcome: 'won',
        clock: RISING_FINAL_YEAR,
        playerVp: scene.risingState.playerVp,
        adversaryVp: scene.risingState.adversaryVp,
        adversariesPlayed: RACE_ADVERSARIES.length,
      });
    });
  });

  // ── Hand economy: hold makes the counter reachable (RISE-0MV5N4A5E006PIXI) ──
  //
  // Placement is optional: after the conversation the player may hold the met
  // spirit in hand instead of placing it. The held spirit stays counter-eligible
  // and the round loop starts the adversary turn, so the player's main source of
  // victory points (the counter) is reachable with no test-seeded hand.

  describe('hand economy — hold to counter', () => {
    const ADVERSARY = ADVERSARIES.find((card) => card.id === 'henry-ii')!;
    const COUNTER_SPIRIT = ROSTER.spirits.find(
      (spirit) => spirit.id === ADVERSARY.counterSpiritId,
    )!;

    it('AC3 — a handless round can hold a spirit and counter the adversary for VP', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        memory: 5,
        hand: [],
        spiritRow: [COUNTER_SPIRIT.id],
        targetSpiritIds: [COUNTER_SPIRIT.id],
        adversaryDeck: [ADVERSARY.id],
      }));
      // A normal play state: no seeded hand.
      expect(scene.risingState.hand).toHaveLength(0);

      // Meet and converse with the only spirit in the row.
      expect(scene.turnController.handleMarketCardClick(0).legal).toBe(true);
      expect(scene.risingState.hand).toContain(COUNTER_SPIRIT.id);
      expect(scene.turnController.handleConversationChoice(0).legal).toBe(true);
      expect(scene.risingState.phase).toBe('placing');

      // Hold it instead of placing it.
      expect(scene.turnController.holdSpirit().legal).toBe(true);
      expect(scene.risingState.hand).toContain(COUNTER_SPIRIT.id);
      expect(scene.risingState.timeline).toHaveLength(0);

      // Holding settles the spirit turn: the adversary plays automatically.
      expect(scene.risingState.phase).toBe('adversary-turn');
      expect(scene.risingState.activeAdversaryId).toBe(ADVERSARY.id);
      expect(scene.risingState.adversaryRow).toEqual([ADVERSARY.id]);

      // Counter with the held spirit: the player's main VP source is reachable.
      const playerBefore = scene.risingState.playerVp;
      const countered = scene.turnController.counterAdversary(COUNTER_SPIRIT.id);
      expect(countered.result.legal).toBe(true);
      expect(countered.resolution?.kind).toBe('exact-pair');
      expect(scene.risingState.playerVp).toBeGreaterThan(playerBefore);
      expect(scene.risingState.hand).not.toContain(COUNTER_SPIRIT.id);
      expect(scene.risingState.phase).toBe('idle');

      // The transcript records the counter and the VP award.
      const types = scene.transcriptRecorder.getTranscript().events.map((event) => event.type);
      expect(types).toContain('counter');
      expect(types).toContain('vp-awarded');
    });

    it('AC2 — held spirits accumulate across rounds and counter a later adversary', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        memory: 5,
        hand: [],
        spiritRow: [COUNTER_SPIRIT.id, EARLIEST],
        targetSpiritIds: [COUNTER_SPIRIT.id],
        adversaryDeck: [ADVERSARY.id],
      }));

      // Round one: hold the counter spirit, then decline the adversary — the
      // held spirit stays in hand across the round boundary.
      scene.turnController.handleMarketCardClick(0);
      scene.turnController.handleConversationChoice(0);
      expect(scene.turnController.holdSpirit().legal).toBe(true);
      expect(scene.risingState.hand).toContain(COUNTER_SPIRIT.id);
      scene.turnController.declineAdversary();
      expect(scene.risingState.phase).toBe('idle');
      expect(scene.risingState.hand).toContain(COUNTER_SPIRIT.id);

      // Round two: meet and hold a second spirit; both are now in hand.
      expect(scene.turnController.handleMarketCardClick(0).legal).toBe(true);
      scene.turnController.handleConversationChoice(0);
      expect(scene.turnController.holdSpirit().legal).toBe(true);
      expect(scene.risingState.hand).toEqual([COUNTER_SPIRIT.id, EARLIEST]);
    });

    it('AC4 — placing still consumes the spirit and awards placement Insight', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        insight: 1,
        adversaryDeck: [],
      }));

      scene.turnController.handleHandCardClick(0);
      const insightBefore = scene.risingState.insight;
      expect(scene.turnController.handleTimelineSlotClick(0).legal).toBe(true);

      expect(scene.risingState.timeline.map((entry) => entry.spiritId)).toEqual([EARLIEST]);
      expect(scene.risingState.hand).not.toContain(EARLIEST);
      expect(scene.risingState.insight).toBeGreaterThan(insightBefore);
      // The clock still holds until the adversary response.
      expect(scene.risingState.clock).toBe(RISING_START_YEAR);
    });
  });

  // ── F1: Autosave and resume acceptance specs (RISE-0MV5QQZDD00112QN) ──
  //
  // The autosave specs pinned by F2 (RISE-0MV5QR3B8000GCLT), the resume specs
  // pinned by F3 (RISE-0MV5QR3G4001C4D3) and the clear spec pinned by F4
  // (RISE-0MV5QR3RS003NDE1) now assert shipped behaviour and are plain `it`.
  //
  // The specs assert observable behaviour only: what lands on the single
  // `THERISING_RUN_SLOT` slot, which overlay the start path offers, and the
  // restored state after Resume / New Game.

  describe('autosave and resume (F1 red specs)', () => {
    const BAND = clockBandYearsForDifficulty('normal');
    const CHECKPOINT_ADVERSARY = ADVERSARIES.find((card) => card.id === 'henry-ii')!;

    /** A resumable checkpoint: mid-session in the transient adversary-turn phase. */
    function checkpointState(overrides: Partial<RisingState> = {}): RisingState {
      return sessionState({
        turn: 4,
        clock: 1385,
        phase: 'adversary-turn',
        playerVp: 3,
        adversaryVp: 2,
        memory: 4,
        insight: 6,
        hand: [MIDDLE],
        spiritRow: [LATEST],
        adversaryDeck: [],
        adversaryRow: [CHECKPOINT_ADVERSARY.id],
        adversaryTimeline: [CHECKPOINT_ADVERSARY.id],
        activeAdversaryId: CHECKPOINT_ADVERSARY.id,
        ...overrides,
      });
    }

    /**
     * AC3 — seed a checkpoint into the shared run slot and then boot the real
     * scene, so the resume path sees it during `create()`.
     */
    async function bootSceneWithCheckpoint(state: RisingState): Promise<TheRisingScene> {
      await saveTurnCheckpoint(new SaveLoadStore(), state);
      return bootScene();
    }

    // ── AC1: Save after every card action ───────────────────

    it('AC1 — autosaves after a spirit placement onto the run slot', async () => {
      const scene = await bootScene();
      const save = vi.spyOn(scene.saveStore, 'saveRunCheckpoint');
      setState(scene, sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        adversaryDeck: [],
      }));

      scene.turnController.handleHandCardClick(0);
      expect(scene.turnController.handleTimelineSlotClick(0).legal).toBe(true);
      await sleep(50);

      expect(save).toHaveBeenCalled();
      const calls = save.mock.calls;
      expect(calls[calls.length - 1][1]).toBe(THERISING_RUN_SLOT);
      const restored = await loadTurnCheckpoint(scene.saveStore);
      expect(restored?.turn).toBe(scene.risingState.turn);
      expect(restored?.timeline).toEqual(scene.risingState.timeline);
    });

    it('AC1 — autosaves after the adversary play and the player response', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({ hand: [COUNTER_SPIRIT.id], adversaryDeck: [ADVERSARY.id] }));
      const save = vi.spyOn(scene.saveStore, 'saveRunCheckpoint');

      expect(scene.turnController.startAdversaryTurn().result.legal).toBe(true);
      await sleep(30);
      expect(save.mock.calls.length).toBeGreaterThanOrEqual(1);

      expect(scene.turnController.counterAdversary(COUNTER_SPIRIT.id).result.legal).toBe(true);
      await sleep(30);
      expect(save.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it('AC1 — autosaves after undo and redo', async () => {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        adversaryDeck: [],
      }));
      scene.turnController.handleHandCardClick(0);
      expect(scene.turnController.handleTimelineSlotClick(0).legal).toBe(true);

      const save = vi.spyOn(scene.saveStore, 'saveRunCheckpoint');
      expect(scene.turnController.undo()).toBe(true);
      await sleep(30);
      expect(save.mock.calls.length).toBeGreaterThanOrEqual(1);

      expect(scene.turnController.redo()).toBe(true);
      await sleep(30);
      expect(save.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    it('AC1 — a rejected checkpoint save never interrupts play (fire-and-forget)', async () => {
      const scene = await bootScene();
      const save = vi
        .spyOn(scene.saveStore, 'saveRunCheckpoint')
        .mockRejectedValue(new Error('quota exceeded'));
      setState(scene, sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        adversaryDeck: [],
      }));

      scene.turnController.handleHandCardClick(0);
      const placed = scene.turnController.handleTimelineSlotClick(0);
      await sleep(50);

      expect(save).toHaveBeenCalled();
      expect(placed.legal).toBe(true);
      expect(scene.risingState.timeline).toHaveLength(1);
      expect(scene.turnController.uiPhase).toBe('idle');
    });

    // ── AC2: Resume prompt and decision paths ───────────────

    it('AC2 — a checkpoint offers Resume and New Game; Resume restores the session', async () => {
      const seeded = checkpointState();
      const scene = await bootSceneWithCheckpoint(seeded);

      const resumeButton = await waitForOverlay(scene, '[ Resume ]');
      expect(overlayText(scene, 'Resume Saved Game?')).not.toBeNull();
      expect(overlayText(scene, '[ New Game ]')).not.toBeNull();

      resumeButton.emit('pointerdown');
      await sleep(300);

      expect(scene.risingState.turn).toBe(seeded.turn);
      expect(scene.risingState.clock).toBe(seeded.clock);
      expect(scene.risingState.phase).toBe(seeded.phase);
      expect(scene.risingState.playerVp).toBe(seeded.playerVp);
      expect(scene.risingState.adversaryVp).toBe(seeded.adversaryVp);
      expect(scene.risingState.hand).toEqual(seeded.hand);
      expect(scene.risingState.spiritRow).toEqual(seeded.spiritRow);
      expect(scene.risingState.adversaryTimeline).toEqual(seeded.adversaryTimeline);
      expect(scene.risingState.adversaryRow).toEqual(seeded.adversaryRow);
    });

    it('AC2/AC3 — New Game clears the checkpoint and starts a fresh session', async () => {
      const scene = await bootSceneWithCheckpoint(checkpointState());

      const newGameButton = await waitForOverlay(scene, '[ New Game ]');
      newGameButton.emit('pointerdown');
      await sleep(300);

      expect(await loadTurnCheckpoint(scene.saveStore)).toBeNull();
      expect(scene.risingState.turn).toBe(0);
      expect(scene.risingState.clock).toBe(RISING_START_YEAR);
      expect(scene.risingState.timeline).toHaveLength(0);
    });

    it('AC2 — with no checkpoint the game starts fresh with no overlay', async () => {
      const scene = await bootScene();
      await sleep(300);

      expect(overlayText(scene, 'Resume Saved Game?')).toBeNull();
      expect(overlayText(scene, '[ Resume ]')).toBeNull();
      expect(scene.risingState.turn).toBe(0);
      expect(scene.risingState.clock).toBe(RISING_START_YEAR);
    });

    // ── AC4: Unfinished games only ──────────────────────────

    it('AC4 — replay mode never loads a checkpoint or shows the resume overlay', async () => {
      const originalSearch = window.location.search;
      window.history.replaceState({}, '', '?mode=replay');
      try {
        const seeded = checkpointState();
        await saveTurnCheckpoint(new SaveLoadStore(), seeded);
        const scene = await bootScene();
        await sleep(300);

        // Replay renders a silent fresh session, never the saved one.
        expect(scene.risingState.turn).toBe(0);
        expect(scene.risingState.clock).toBe(RISING_START_YEAR);
        expect(overlayText(scene, 'Resume Saved Game?')).toBeNull();
        expect(overlayText(scene, '[ Resume ]')).toBeNull();
        // ...and it must neither load nor clear the player's checkpoint.
        expect(await loadTurnCheckpoint(scene.saveStore)).not.toBeNull();
      } finally {
        window.history.replaceState({}, '', originalSearch);
      }
    });

    it('AC4 — the checkpoint is cleared when the clock reaches 1916', async () => {
      const scene = await bootScene();
      const nearEnd = sessionState({
        clock: RISING_FINAL_YEAR - BAND,
        playerVp: 6,
        adversaryVp: 1,
        phase: 'adversary-turn',
        activeAdversaryId: ADVERSARY.id,
        adversaryRow: [ADVERSARY.id],
        adversaryTimeline: [ADVERSARY.id],
        adversaryDeck: [],
      });
      setState(scene, nearEnd);
      // Simulate an autosaved checkpoint from the live session.
      await saveTurnCheckpoint(scene.saveStore, nearEnd);
      expect(await loadTurnCheckpoint(scene.saveStore)).not.toBeNull();

      scene.turnController.declineAdversary();
      await sleep(300);

      expect(scene.risingState.clock).toBe(RISING_FINAL_YEAR);
      expect(await loadTurnCheckpoint(scene.saveStore)).toBeNull();
    });

    it('AC2 — the end-of-round save runs before the finished-game clear', async () => {
      const scene = await bootScene();
      // Observe the exact store calls so the order is deterministic rather
      // than inferred from the final state alone.
      const save = vi.spyOn(scene.saveStore, 'saveRunCheckpoint');
      const remove = vi.spyOn(scene.saveStore, 'remove');
      const nearEnd = sessionState({
        clock: RISING_FINAL_YEAR - BAND,
        playerVp: 6,
        adversaryVp: 1,
        phase: 'adversary-turn',
        activeAdversaryId: ADVERSARY.id,
        adversaryRow: [ADVERSARY.id],
        adversaryTimeline: [ADVERSARY.id],
        adversaryDeck: [],
      });
      setState(scene, nearEnd);

      scene.turnController.declineAdversary();
      await sleep(300);

      expect(save).toHaveBeenCalled();
      expect(remove).toHaveBeenCalled();
      // The finished game is saved by the settled session's autosave and then
      // cleared by the game-end finalisation; the clear must come last so the
      // finished state is never re-saved after being cleared.
      const lastSave = Math.max(...save.mock.invocationCallOrder);
      const firstClear = remove.mock.invocationCallOrder[0];
      expect(lastSave).toBeLessThan(firstClear);
      expect(await loadTurnCheckpoint(scene.saveStore)).toBeNull();
    });
  });

  // ── End-to-end autosave/resume journeys (RISE-0MV5QR3KQ0057VBN) ──
  //
  // The F1 specs exercise each decision path in isolation. These journeys
  // stitch the whole flow together as a player lives it: play a card, lose the
  // tab, reopen the game and either resume exactly where they left off or start
  // a clean new session. They assert observable behaviour only — the state the
  // reloaded scene holds after the player's choice.

  describe('end-to-end autosave/resume journey', () => {
    /** Deep-clone the session state captured before a reload. */
    function snapshot(state: RisingState): RisingState {
      // A clone, so the live scene cannot mutate the captured baseline.
      return JSON.parse(JSON.stringify(state)) as RisingState;
    }

    /**
     * Play one card through the public interaction handlers and return the
     * settled, checkpointed scene. The empty adversary deck keeps the journey
     * to a single card play (no automatic adversary turn).
     */
    async function playCheckpointedCard(): Promise<TheRisingScene> {
      const scene = await bootScene();
      setState(scene, sessionState({
        hand: [EARLIEST],
        spiritRow: [MIDDLE, LATEST],
        phase: 'placing',
        activeSpiritId: EARLIEST,
        adversaryDeck: [],
      }));
      scene.turnController.handleHandCardClick(0);
      expect(scene.turnController.handleTimelineSlotClick(0).legal).toBe(true);
      await sleep(100);
      return scene;
    }

    it('AC1 — a played card is checkpointed, and Resume restores the exact session', async () => {
      let scene = await playCheckpointedCard();

      // The card settled into a written checkpoint...
      const saved = await loadTurnCheckpoint(scene.saveStore);
      expect(saved).not.toBeNull();
      expect(saved!.placedSpiritIds).toEqual([EARLIEST]);
      const beforeReload = snapshot(scene.risingState);

      // ...and the checkpoint survives a full scene reload (the tab was closed
      // and the game reopened) by offering the built-in resume overlay.
      scene = await reloadScene();
      const resumeButton = await waitForOverlay(scene, '[ Resume ]');
      expect(overlayText(scene, 'Resume Saved Game?')).not.toBeNull();

      resumeButton.emit('pointerdown');
      await sleep(300);

      // Resume restores the exact state the player left behind.
      expect(scene.risingState).toEqual(beforeReload);
      expect(scene.risingState.placedSpiritIds).toEqual([EARLIEST]);
    });

    it('AC1/AC4 — a reloaded checkpoint starts fresh when New Game is chosen', async () => {
      let scene = await playCheckpointedCard();
      expect(await loadTurnCheckpoint(scene.saveStore)).not.toBeNull();

      // Reload, then choose New Game over the offered Resume.
      scene = await reloadScene();
      const newGameButton = await waitForOverlay(scene, '[ New Game ]');
      newGameButton.emit('pointerdown');
      await sleep(300);

      // The checkpoint is cleared and a brand-new session stands.
      expect(await loadTurnCheckpoint(scene.saveStore)).toBeNull();
      expect(scene.risingState.turn).toBe(0);
      expect(scene.risingState.clock).toBe(RISING_START_YEAR);
      expect(scene.risingState.timeline).toHaveLength(0);
      expect(scene.risingState.hand).toHaveLength(0);
      expect(scene.risingState.placedSpiritIds).toHaveLength(0);
    });
  });
});
