/**
 * 1916: The Rising — interaction browser tests (F9, AC1–AC5,
 * RISE-0MV9MDT7W001TUGP).
 *
 * Boots the real {@link TheRisingScene} in a headless Phaser browser and
 * exercises the confirmed draw-or-play loop through its public interaction
 * handlers (and real DOM pointer events on the canvas):
 *
 *   - AC1 — the scene renders the shared 5-slot board, both hands, the draw
 *     pile and the clock/VP HUD;
 *   - AC2 — free **draw** (click the draw deck; gated at the hand cap) and
 *     **play** (click or drag a hand card onto any free player slot);
 *   - AC3 — the end-of-board resolution: per-slot face-offs, VP accrual, the
 *     monotonic death-date clock, the sweep, and the game-over modal. The
 *     outcome plays as a **gated** beat sequence (sweep → face-off reveal →
 *     winning-card VP fly-in → clock/VP pops, RISE-0MVCRIASQ000KZ3Y): the
 *     rules state settles immediately, while player input, the auto adversary
 *     turn and the game-over modal are held until the final beat;
 *   - AC5 — the retired models (conversation, Memory/Insight, timeline,
 *     Spirit Row) are gone from the state and the renderer.
 *
 * The tests assert observable behaviour on the public state, renderer and
 * controller — never the shape of the implementation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { waitForScene } from '@core-tests/helpers/waitForScene';
import { SaveLoadStore } from '@core-engine';
import { clearTurnCheckpoint } from '../../src/TheRisingSaveLoad';
import {
  BOARD_SLOT_COUNT,
  HAND_CAP,
  STARTING_HAND_SIZE,
  createInitialState,
  topOfStack,
  type BoardSlot,
  type RisingState,
} from '../../src/TheRisingState';
import { ROSTER } from '../../src/TheRisingContent';
import type { SlotFaceOff } from '../../src/TheRisingRules';
import { applyPlay, resolveBoardFaceOffs, resolveFillTriggeredBoard, stateBoardToLoopBoard } from '../../src/TheRisingRules';
import { CONFIRMED_CLOCK_MAX_STEP_YEARS, advanceClockToLatestWinning } from '../../src/TheRisingClock';
import {
  RISING_ATTACK_BEAT_DURATION,
  RISING_ANIM_DURATION,
  RISING_DEAL_FLIP_MS,
  RISING_END_ROUND_FLY_IN_OFFSET,
  RISING_END_ROUND_RELEASE_OFFSET,
  RISING_END_ROUND_REVEAL_OFFSET,
  RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
  RISING_CASCADE_STEP_INTERVAL,
  RISING_SPLIT_AND_DISSOLVE_DURATION,
  attackBeatOffset,
  splitBeatOffset,
} from '../../src/scenes/TheRisingAnimator';
import { THERISING_SFX_KEYS } from '../../src/scenes/TheRisingConstants';
import { CARD_DATES_FONT_SIZE } from '../../src/scenes/TheRisingCardFace';
import { PORTRAIT_MANIFEST } from '../../src/TheRisingPortraits';
import { EMBLEM_ORIGIN_STATEMENT } from '../../src/TheRisingAttribution';
import {
  RISING_BOARD_CARD_OFFSET,
  RISING_BOTH_CARD_VP_LABEL,
  RISING_FACE_OFF_DEPTH,
  RISING_TIMELINE_SHIFT_LABEL,
  risingEndStateCopy,
  type TheRisingRenderer,
} from '../../src/scenes/TheRisingRenderer';
import { GAME_H, GAME_W, ILLEGAL_MOVE_TOAST_DEPTH, ILLEGAL_MOVE_TOAST_DWELL_MS, ILLEGAL_MOVE_TOAST_Y } from '@ui/constants';
import { RISING_PLAYER_BACK_KEY } from '../../src/scenes/TheRisingDeckAssets';
import { dismissIllegalMoveToast } from '@ui';

import {
  resetProgressionMechanicOverride,
  setProgressionMechanicOverride,
} from '../../src/TheRisingProgression';

// This suite is the `latestDeath` regression gate: the shipped mechanic
// defaults to `progressiveFaceOff`, so pin every scene/controller-driven test
// here to the legacy cadence it was written against (RISE-0MVM8CS9S004ADDS).
beforeEach(() => {
  setProgressionMechanicOverride('latestDeath');
});
afterEach(() => {
  resetProgressionMechanicOverride();
});

const EARLIEST = 'diarmait-mac-murchada';
const MIDDLE = 'ruaidri-ua-conchobair';
const LATEST = 'aoife-mac-murrough';
const TARGETS = [EARLIEST, MIDDLE, LATEST] as const;

/**
 * Poll interval (ms) for the completion-driven waits below.
 */
const SCENE_WAIT_POLL_INTERVAL_MS = 25;

/**
 * Wall-clock safety ceiling (ms) for a single completion-driven wait.
 *
 * The end-of-round beats are Phaser *timer events*: they advance with the
 * frame delta, which `TimeStep` clamps (`minFps` 5 → at most 200 ms per frame)
 * and smooths over a delta history. `scene.time.now` is the **RAF timestamp**,
 * not that accumulated delta, so on a CPU-starved host it races ahead of the
 * timer clock — the observable state ("this beat has fired") is the only
 * reliable progress signal. The waits therefore poll for their observable
 * outcome and this ceiling only caps a wedged game loop
 * (RISE-0MVDZIAIC001619J, RISE-0MVK155EU0030ZP6).
 *
 * 40 s is a generous multiple of the longest wait's nominal pacing (~5.4 s),
 * and it keeps a genuinely stuck wait below the browser project's 60 s test
 * timeout (`vite.config.ts`) so the failure surfaces as an assertion.
 */
const SCENE_WAIT_WALL_LIMIT_MS = 40_000;

/**
 * Poll until `predicate` holds, capped by a wall-clock safety ceiling.
 *
 * Returns `true` as soon as the observable outcome is present; otherwise
 * gives up after `wallLimitMs` and re-checks once, so a genuinely stuck
 * sequence still fails (rather than hanging) at the assertion.
 */
async function waitForCondition(
  predicate: () => boolean,
  wallLimitMs: number,
): Promise<boolean> {
  const wallDeadline = Date.now() + wallLimitMs;
  while (Date.now() < wallDeadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, SCENE_WAIT_POLL_INTERVAL_MS));
  }
  return predicate();
}

/** A battle-ready state: a 3-card draw deck and a controlled starting hand. */
function sessionState(overrides: Partial<RisingState> = {}): RisingState {
  return {
    ...createInitialState({
      seed: 'f9-interaction',
      drawDeck: [...TARGETS, 'art-macmurrough-kavanagh'],
      startingHand: [EARLIEST, MIDDLE],
    }),
    ...overrides,
  };
}

describe('TheRisingScene draw-or-play interaction (F9, AC1/AC2)', () => {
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

    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    expect(scene).toBeTruthy();
    return scene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** Dispatch a native DOM click (mousedown + mouseup) at scene coordinates. */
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

  /** Simulate a full drag gesture from (sx,sy) to (dx,dy) at scene coordinates. */
  async function simulateDrag(
    scene: TheRisingScene,
    sx: number,
    sy: number,
    dx: number,
    dy: number,
  ): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const at = (type: string, x: number, y: number) =>
      canvas.dispatchEvent(new MouseEvent(type, {
        clientX: rect.left + (x / scene.scale.width) * rect.width,
        clientY: rect.top + (y / scene.scale.height) * rect.height,
        bubbles: true, cancelable: true, view: window, button: 0,
      }));
    at('mousedown', sx, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    at('mousemove', sx + 6, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    at('mousemove', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 80));
    at('mouseup', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  it('AC1 — renders the shared board, both hands, the draw pile and the HUD', async () => {
    const scene = await bootScene();
    const renderer: TheRisingRenderer = scene.boardRenderer;

    expect(renderer.boardSlots()).toHaveLength(BOARD_SLOT_COUNT);
    expect(renderer.handView).toBeTruthy();
    expect(renderer.adversaryHandView).toBeTruthy();
    expect(renderer.drawDeckPile).toBeTruthy();
    expect(renderer.playerVpText.text).toContain('Player VP');
    expect(renderer.adversaryVpText.text).toContain('Adversary VP');
    expect(renderer.clockText.text).toContain('Rising Clock');
  });

  it('AC1 — a fresh session deals a starting hand of three', async () => {
    const scene = await bootScene();
    expect(scene.risingState.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(scene.risingState.drawDeck.length + scene.risingState.hand.length).toBe(
      ROSTER.spirits.length,
    );
  });

  it('AC2 — clicking the draw deck draws the front card into the hand for free', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());
    const layout = scene.boardRenderer.getLayout();

    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // The draw settled with no conversation and no Memory spend.
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.phase).not.toBe('conversing');
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC2 — the draw action is gated at the hand cap of five', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({
      hand: [EARLIEST, MIDDLE, LATEST, 'a', 'b'],
      drawDeck: ['c'],
    }));

    const result = scene.turnController.handleDrawCard();
    expect(result.legal).toBe(false);
    expect(scene.risingState.hand).toHaveLength(HAND_CAP);
    expect(scene.risingState.drawDeck).toEqual(['c']);
  });

  it('AC2 — clicking a board slot without a selection is rejected', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());

    const played = scene.turnController.handleBoardSlotClick(0);
    expect(played.legal).toBe(false);
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC2 — selecting a hand card and clicking any free slot places it', async () => {
    const scene = await bootScene();
    setState(scene, sessionState());

    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);

    const placed = scene.turnController.handleBoardSlotClick(3);
    expect(placed.legal).toBe(true);
    expect(topOfStack(scene.risingState.board, 3, 'player')?.spiritId).toBe(EARLIEST);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(scene.turnController.selectedHandIndex).toBeNull();
  });

  it('AC2 — a slot already holding a player card rejects a second play', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST, MIDDLE] });
    setState(scene, state);

    scene.turnController.handleHandCardClick(0);
    const first = scene.turnController.handleBoardSlotClick(0);
    expect(first.legal).toBe(true);

    // The adversary auto-round may also have played, but the player card at
    // slot 0 remains; a second player card cannot share the slot.
    scene.turnController.handleHandCardClick(1);
    const second = scene.turnController.handleBoardSlotClick(0);
    expect(second.legal).toBe(false);
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(EARLIEST);
  });

  it('AC2 — a hand card can be dragged onto a free board slot', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST, MIDDLE] });
    setState(scene, state);

    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[2];
    expect(source).toBeTruthy();

    await simulateDrag(scene, source!.x, source!.y, target.x, target.y);

    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe(EARLIEST);
    expect(scene.risingState.hand).not.toContain(EARLIEST);
  });

  it('AC2 — undo returns the played card to the hand', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST] });
    setState(scene, state);

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(0);
    expect(placed.legal).toBe(true);
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(EARLIEST);

    // Wait for the auto-started adversary round to settle so undo is clean.
    await sleep(50);
    const undone = scene.turnController.undo();
    expect(undone).toBe(true);
    expect(scene.risingState.board[0]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(EARLIEST);
  });

  it('AC1 — clicking the already-selected hand card again deselects it and frees the draw action', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE] }));

    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.turnController.uiPhase).toBe('placing');
    expect(scene.boardRenderer.handView.getSelected()).toBe(0);

    // The same-card click is a legal no-op: the selection clears and the
    // renderer returns the card to its resting row position.
    const deselected = scene.turnController.handleHandCardClick(0);
    expect(deselected.legal).toBe(true);
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(scene.turnController.uiPhase).toBe('idle');
    expect(scene.boardRenderer.handView.getSelected()).toBeNull();

    // After deselecting, the draw action is accepted again — a free draw (no
    // "A turn is already in progress." rejection).
    const handBefore = scene.risingState.hand.length;
    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);
    expect(scene.risingState.hand).toHaveLength(handBefore + 1);
  });

  it('AC3 — deselect/re-select toggling is idempotent, leaves hand/clock/VP/board unchanged', async () => {
    const scene = await bootScene();
    const state = sessionState({ hand: [EARLIEST, MIDDLE] });
    setState(scene, state);
    const snapshot = {
      hand: [...state.hand],
      clock: state.clock,
      playerVp: state.playerVp,
      adversaryVp: state.adversaryVp,
      board: state.board,
    };

    // select → deselect → select → deselect. Clicking the same card again
    // deselects; switching to another card re-selects without mutating state.
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleHandCardClick(1);
    scene.turnController.handleHandCardClick(1);

    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(scene.turnController.uiPhase).toBe('idle');
    expect(scene.boardRenderer.handView.getSelected()).toBeNull();
    expect(scene.risingState.hand).toEqual(snapshot.hand);
    expect(scene.risingState.clock).toEqual(snapshot.clock);
    expect(scene.risingState.playerVp).toBe(snapshot.playerVp);
    expect(scene.risingState.adversaryVp).toBe(snapshot.adversaryVp);
    expect(scene.risingState.board).toEqual(snapshot.board);
  });

  it('AC4 — selecting a different hand card still switches the selection, and deselect stays available', async () => {
    const scene = await bootScene();
    setState(scene, sessionState({ hand: [EARLIEST, MIDDLE] }));

    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.selectedHandIndex).toBe(0);
    expect(scene.boardRenderer.handView.getSelected()).toBe(0);

    // A different card switches the selection (existing behaviour preserved).
    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndex).toBe(1);
    expect(scene.boardRenderer.handView.getSelected()).toBe(1);

    // The deselect path remains available from the switched state.
    scene.turnController.handleHandCardClick(1);
    expect(scene.turnController.selectedHandIndex).toBeNull();
    expect(scene.turnController.uiPhase).toBe('idle');
    expect(scene.boardRenderer.handView.getSelected()).toBeNull();
  });
});

// ── End-of-board resolution (AC3) ─────────────────────────

describe('TheRisingScene end-of-board resolution (F9, AC3)', () => {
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
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /**
   * A board that is one player play away from full: slots 0–3 hold both sides,
   * slot 4 holds only the adversary. The player's final play to slot 4 fills
   * the board and triggers the resolution.
   *
   * Rewritten chronologically for the ordered-placement rule
   * (RISE-0MVLJDUTM006NQIL, AC6): the hand card cathal-crobhdearg (s2, d. 1224)
   * is legal at slot 4 right of the ruaidri cards (d. 1198) and is contemporary
   * with Henry II (their adult windows overlap 1171–1189), so the final play
   * may contest the slot under the coexistence rule
   * (RISE-0MVLFQGU7002K8KY).
   *
   * Confirmed values (strength/death):
   *  - ruaidri-ua-conchobair 3/1198 vs henry-ii 3/1189 → equal totals (both
   *    gain the +1 chronological bonus) → tie → player wins, no VP, adversary
   *    removed;
   *  - cathal-crobhdearg 2+1/1224 vs henry-ii 3+1/1189 → the adversary wins
   *    slot 4, scoring the player's base strength (2 VP);
   *  - the death sweep then removes every card dead before the new clock
   *    (1198) — the slot-4 henry-ii card is swept, the surviving ruaidri
   *    cards stay;
   *  - the auto adversary round then re-plays henry-ii into the free slot 4.
   */
  function boardAwaitingFinalPlay(): BoardSlot[] {
    const slots: BoardSlot[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      slots.push({
        player:
          slot < BOARD_SLOT_COUNT - 1
            ? [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }]
            : [],
        adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
      });
    }
    return slots;
  }

  function setBoardState(
    scene: TheRisingScene,
    overrides: Partial<RisingState> = {},
  ): RisingState {
    const state = sessionState({
      hand: ['cathal-crobhdearg'],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
      board: boardAwaitingFinalPlay(),
      ...overrides,
    });
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /**
   * Wait out the whole gated end-of-round sequence (F1 pacing).
   *
   * The controller releases `isResolutionSequencePlaying` on the sequence's
   * final beat, so poll for that release instead of sleeping a fixed window:
   * the beats are Phaser timer events whose clock is delta-clamped and
   * smoothed, so any fixed wall-clock wait races a starved host
   * (RISE-0MVDZIAIC001619J, RISE-0MVK155EU0030ZP6).
   */
  async function waitForRoundSequence(): Promise<void> {
    const scene = game?.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene | undefined;
    if (!scene) return;
    await waitForCondition(
      () => !scene.turnController.isResolutionSequencePlaying,
      SCENE_WAIT_WALL_LIMIT_MS,
    );
  }

  /** Dispatch a native DOM click (mousedown + mouseup) at scene coordinates. */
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

  /**
   * Poll until *predicate* holds, capped by the shared safety ceiling.
   *
   * Callers await an observable outcome (a beat count, a sprite back at rest),
   * never a fixed pacing window — the ordering of the beats is asserted
   * separately from the exported pacing constants.
   */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  /**
   * A board one play away from full where **every** contested winner survives
   * the resolution.
   *
   * The player holds one 1916 spirit (james-connolly, strength 3) in slots 0–3
   * and plays another 1916 spirit (roger-casement, strength 3) into slot 4;
   * each slot ties the strength-3 adversary (general-john-maxwell, d. 1916 —
   * contemporary with both 1916 figures, so the slot is contestable under the
   * coexistence rule), so the player wins every pair and no winning card is
   * dead before the clock — every contested pair keeps a winner sprite to
   * attack with (a swept winner would legitimately degrade to a panel-only
   * slot). The clock advances by one step cap (1169 + 300 = 1469), so the 1916
   * winners are all safely after it.
   */
  function boardWithSurvivingWinners(): BoardSlot[] {
    return Array.from({ length: BOARD_SLOT_COUNT }, (_, slot) => ({
      player:
        slot < BOARD_SLOT_COUNT - 1
          ? [{ spiritId: 'james-connolly', eraId: 'road-to-the-rising', year: 1916 }]
          : [],
      adversary: [{
        adversaryId: 'general-john-maxwell',
        eraId: 'road-to-the-rising',
        year: 1916,
      }],
    }));
  }

  it('AC3 — filling the board resolves every slot: ties are player wins, VP = loser strength, clock is monotonic', async () => {
    const scene = await bootScene();
    // The adversary hand holds a card that died after the surviving player row
    // (thomas-de-clare d. 1287, right of ruaidri d. 1198), so its post-round
    // placement is legal on the **shared** timeline
    // (RISE-0MVNZXRMZ001EZTC); henry-ii (d. 1189) could only be discarded there.
    const before = setBoardState(scene, {
      adversaryHand: ['thomas-de-clare', 'henry-ii', 'henry-ii', 'henry-ii', 'henry-ii'],
    });
    const playerVpBefore = before.playerVp;
    const adversaryVpBefore = before.adversaryVp;

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    // The resolution settled the match back to idle (decks are not exhausted).
    expect(scene.risingState.phase).toBe('idle');
    expect(scene.risingState.gameOver).toBe(false);

    // The clock advanced monotonically to the latest winning death year.
    expect(scene.risingState.clock).toBe(1198);

    // Slot 0–3 ties are player wins: the henry-ii cards lose and are swept —
    // the resolved board settles immediately (AC2).
    for (let slot = 1; slot < BOARD_SLOT_COUNT - 1; slot += 1) {
      expect(topOfStack(scene.risingState.board, slot, 'player')?.spiritId).toBe(MIDDLE);
      expect(scene.risingState.board[slot]?.adversary).toEqual([]);
    }
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(MIDDLE);
    expect(scene.risingState.board[0]?.adversary).toEqual([]);
    // The final slot-4 battle was won by the adversary (strongbow 2 beats the
    // player's LATEST card) and then swept by the clock; the resolved board
    // holds no adversary card there yet.
    expect(scene.risingState.board[BOARD_SLOT_COUNT - 1]?.player).toEqual([]);
    expect(scene.risingState.board[BOARD_SLOT_COUNT - 1]?.adversary).toEqual([]);

    // AC3 — the gated presentation holds the next round back: no auto
    // adversary turn, no draw and no undo while the sequence plays.
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);
    expect(scene.turnController.startAdversaryTurn().result.legal).toBe(false);
    expect(scene.turnController.undo()).toBe(false);
    expect(scene.turnController.handleDrawCard().legal).toBe(false);

    // …and only after the sequence completes (AC2) does the win-aware auto
    // adversary round run: it refuses the losing slots 0–3 (ruaidri 3 + the
    // +1 chronological bonus beats henry-ii 3) and plays the only slot with
    // no player card yet (4).
    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
    expect(topOfStack(scene.risingState.board, BOARD_SLOT_COUNT - 1, 'adversary')?.adversaryId).toBe(
      'thomas-de-clare',
    );
    expect(scene.risingState.board[0]?.adversary).toEqual([]);

    // Ties score nothing; only the adversary's slot-4 win scores (loser base
    // strength = 2).
    expect(scene.risingState.playerVp).toBe(playerVpBefore);
    expect(scene.risingState.adversaryVp).toBe(adversaryVpBefore + 2);
  });

  it('AC3 — the renderer paints a visible per-slot face-off indication (strengths, divider, winner, +N VP badge) and clears it (AC1/AC3/AC5)', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer as unknown as {
      showFaceOffIndication(battle: SlotFaceOff): {
        slotIndex: number;
        container: Phaser.GameObjects.Container;
        playerStrength: Phaser.GameObjects.Text;
        adversaryStrength: Phaser.GameObjects.Text;
        divider: Phaser.GameObjects.Rectangle;
        winnerHighlight: Phaser.GameObjects.Rectangle;
        vpBadge: Phaser.GameObjects.Text;
      } | undefined;
      getFaceOffIndications(): ReadonlyMap<number, unknown>;
      clearFaceOffIndications(): void;
    };

    // A battle the renderer must present: adversary power 3 vs player power 4
    // with the +1 chronological bonus folded into the totals (AC2 — it only
    // presents the resolution data, it never recomputes the rules).
    const battle: SlotFaceOff = {
      slotIndex: 2,
      playerId: MIDDLE,
      adversaryId: 'henry-ii',
      playerStrength: 3,
      adversaryStrength: 3,
      playerBonus: 1,
      adversaryBonus: 1,
      playerSupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
      adversarySupport: { helpers: [], helperIds: [], totalStrength: 0, bonus: 0 },
      playerTotal: 4,
      adversaryTotal: 4,
      tie: false,
      winner: 'player',
      loser: 'adversary',
      loserCardId: 'henry-ii',
      playerVp: 3,
      adversaryVp: 0,
    };

    const view = renderer.showFaceOffIndication(battle);
    expect(view).toBeDefined();
    if (!view) return;

    // Both sides' total strengths are painted (base + chronological bonus).
    expect(view.playerStrength.text).toBe('4');
    expect(view.adversaryStrength.text).toBe('4');
    // The contest divider and the winner highlight are present.
    expect(view.winnerHighlight).toBeDefined();
    // The `+N VP` badge matches the winning side's award from the data.
    expect(view.vpBadge.text).toBe('+3 VP');
    // Named display objects make the comparison inspectable (AC3).
    expect(view.container.name).toBe('face-off-indicator-2');
    expect(view.playerStrength.name).toBe('face-off-player-strength-2');
    expect(view.adversaryStrength.name).toBe('face-off-adversary-strength-2');
    expect(view.divider.name).toBe('face-off-divider-2');
    expect(view.winnerHighlight.name).toBe('face-off-winner-highlight-2');
    expect(view.vpBadge.name).toBe('face-off-vp-badge-2');
    // The container carries the compatible `faceOff` data marker.
    expect((view.container.getData('faceOff') as { won: boolean } | null)?.won).toBe(true);

    // AC5 — the overlay can be cleared wholesale: no lingering sprites.
    renderer.clearFaceOffIndications();
    expect(renderer.getFaceOffIndications().size).toBe(0);
    expect(view.container.active).toBe(false);
  });

  it('AC1 — the renderer presents the slot-0 both-card award and the timeline shift distinctly, then clears both', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer as unknown as {
      showBothCardVpIndication(
        slotIndex: number,
        side: 'player' | 'adversary',
        ownStrengthVp: number,
      ): {
        container: Phaser.GameObjects.Container;
        label: Phaser.GameObjects.Text;
        vpBadge: Phaser.GameObjects.Text;
      } | undefined;
      getBothCardVpIndications(): ReadonlyMap<number, unknown>;
      showTimelineShiftIndication(): {
        container: Phaser.GameObjects.Container;
        label: Phaser.GameObjects.Text;
      };
      getTimelineShiftIndication(): { container: Phaser.GameObjects.Container } | null;
      clearFaceOffIndications(): void;
    };

    // The both-card award is a distinct panel: a BOTH CARDS caption carrying
    // the winner's own-card VP (never the combined face-off total).
    const bothCard = renderer.showBothCardVpIndication(0, 'player', 3);
    expect(bothCard).toBeDefined();
    if (!bothCard) return;
    expect(bothCard.label.text).toBe('BOTH CARDS');
    expect(bothCard.vpBadge.text).toBe('+3 VP');
    expect(bothCard.container.name).toBe('both-card-vp-indicator-0');
    expect(bothCard.label.name).toBe('both-card-vp-label-0');
    expect(bothCard.vpBadge.name).toBe('both-card-vp-badge-0');
    expect(
      (bothCard.container.getData('bothCardVp') as { gainedVp: number } | null)?.gainedVp,
    ).toBe(3);

    // The timeline shift is named on its own banner; a second presentation
    // replaces the banner instead of stacking a second one.
    const firstShift = renderer.showTimelineShiftIndication();
    expect(firstShift.container.name).toBe('timeline-shift-indicator');
    expect(firstShift.label.text).toBe('Timeline shifts left');
    expect(firstShift.label.name).toBe('timeline-shift-label');
    const secondShift = renderer.showTimelineShiftIndication();
    expect(firstShift.container.active).toBe(false);
    expect(renderer.getTimelineShiftIndication()).not.toBeNull();
    expect(secondShift.container.active).toBe(true);

    // One clear settles every resolution overlay (no lingering sprites).
    renderer.clearFaceOffIndications();
    expect(renderer.getBothCardVpIndications().size).toBe(0);
    expect(renderer.getTimelineShiftIndication()).toBeNull();
    expect(bothCard.container.active).toBe(false);
    expect(secondShift.container.active).toBe(false);
  });

  it('AC1 — the painted indication mirrors the pure resolveBoardFaceOffs data (totals incl. +1 bonus, winner, +N VP)', async () => {
    const scene = await bootScene();
    const state = setBoardState(scene);
    // Drive the renderer from the pure rules output, exactly as the
    // controller does — the renderer only presents the resolution data.
    const resolution = resolveBoardFaceOffs(stateBoardToLoopBoard(state));
    const renderer = scene.boardRenderer as unknown as {
      showFaceOffIndication(battle: SlotFaceOff): {
        slotIndex: number;
        container: Phaser.GameObjects.Container;
        playerStrength: Phaser.GameObjects.Text;
        adversaryStrength: Phaser.GameObjects.Text;
        vpBadge: Phaser.GameObjects.Text;
      } | undefined;
      clearFaceOffIndications(): void;
    };

    const battle = resolution.faceOffs.find((b) => b.slotIndex === 1);
    expect(battle).toBeDefined();
    if (!battle) return;
    const view = renderer.showFaceOffIndication(battle);
    expect(view).toBeDefined();
    if (!view) return;

    // The painted text is the pure per-slot total (base + chronological +1).
    expect(view.playerStrength.text).toBe(`${battle.playerTotal}`);
    expect(view.adversaryStrength.text).toBe(`${battle.adversaryTotal}`);
    // The `+N VP` badge is the winning side's award from the resolution data.
    const expectedVp = battle.winner === 'player' ? battle.playerVp : battle.adversaryVp;
    expect(view.vpBadge.text).toBe(`+${expectedVp} VP`);
    // The container exposes the compatible faceOff data marker (AC3).
    const marker = view.container.getData('faceOff') as { won: boolean; gainedVp: number };
    expect(marker.won).toBe(true);
    expect(marker.gainedVp).toBe(expectedVp);
    renderer.clearFaceOffIndications();
  });

  it('AC4 — the three SFX keys are reserved with the sfx- convention and route through SoundManager paths (animator unit-tested)', async () => {
    // Reserved keys follow the shared convention (no game namespace).
    expect(THERISING_SFX_KEYS.FACE_OFF_REVEAL).toBe('sfx-face-off-reveal');
    expect(THERISING_SFX_KEYS.FLOAT_IN_WHOOSH).toBe('sfx-float-in-whoosh');
    expect(THERISING_SFX_KEYS.LAND_TICK).toBe('sfx-land-tick');
    for (const key of Object.values(THERISING_SFX_KEYS)) {
      expect(key).toMatch(/^sfx-/);
    }
    // The animator unit suite asserts the three beats play through
    // SoundManager/safePlaySound in order (reveal → whoosh → tick); here we
    // assert the resolution actually invokes the sequenced SFX method on the
    // live animator (which resolves through safePlaySound/Scene.sound).
    const scene = await bootScene();
    const playSpy = vi.spyOn(scene.animator, 'playFaceOffSfxSequence');
    setBoardState(scene);
    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);
    // Gated pacing (AC1): the SFX sequence launches on the reveal beat, not
    // synchronously with the resolution commit.
    expect(playSpy).not.toHaveBeenCalled();
    await waitForRoundSequence();
    expect(playSpy).toHaveBeenCalledTimes(1);
    playSpy.mockRestore();
  });

  it('AC3 — resolving the board leaves no face-off indication sprites behind after the presentation (AC5)', async () => {
    const scene = await bootScene();
    setBoardState(scene);

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    // Wait out the gated reveal/sweep presentation and the auto adversary
    // round's repaint; when the board settles, no indication may linger.
    await waitForRoundSequence();
    const renderer = scene.boardRenderer as unknown as {
      getFaceOffIndications(): ReadonlyMap<number, unknown>;
    };
    expect(renderer.getFaceOffIndications().size).toBe(0);
  });

  it('AC1/AC2/AC7 — the VP flight flies a disposable ghost, so every surviving winner keeps a live board sprite (RISE-0MVNPPH0L006M86F)', async () => {
    const scene = await bootScene();
    setBoardState(scene);
    const renderer = scene.boardRenderer as unknown as {
      playerVpText: { x: number; y: number; text: string };
      adversaryVpText: { x: number; y: number; text: string };
      findBoardCard(
        side: 'player' | 'adversary',
        slot: number,
      ): Phaser.GameObjects.Container | undefined;
    };
    const animator = scene.turnController.animator as unknown as {
      flyToVpCounter(
        target: Phaser.GameObjects.Container,
        destination: { x: number; y: number },
        onComplete?: () => void,
      ): void;
    };
    const adversaryVpBefore = scene.risingState.adversaryVp;

    // Record what the flight is handed and land each flight at once (the
    // travel itself is animator-unit-tested). The observation runs *inside*
    // the flight call, so it sees the board before any later repaint can
    // mask a destroyed survivor.
    const flights: Array<{
      side: 'player' | 'adversary';
      slot: number;
      counterX: number;
      survivorLive: boolean;
      survivorIsFlightTarget: boolean;
      ghostDestroyedOnLanding: boolean;
    }> = [];
    const flightSpy = vi
      .spyOn(animator, 'flyToVpCounter')
      .mockImplementation((target, destination, onComplete) => {
        const side = target.getData('vpFlightSide') as 'player' | 'adversary';
        const slot = Number(target.getData('vpFlightSlot'));
        const survivor = renderer.findBoardCard(side, slot);
        onComplete?.();
        flights.push({
          side,
          slot,
          counterX: destination.x,
          survivorLive: Boolean(survivor && survivor.active && survivor.visible),
          survivorIsFlightTarget: survivor === target,
          ghostDestroyedOnLanding: target.active === false,
        });
      });

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    // The four player winners (slots 0–3) fly; slot 4's adversary winner is
    // swept by the death clock, so it has no card left on the board to fly
    // (AC3: only genuinely removed cards leave).
    await waitUntil(() => flights.length >= BOARD_SLOT_COUNT - 1);
    flightSpy.mockRestore();

    expect(flights.map((flight) => flight.slot)).toEqual([0, 1, 2, 3]);
    for (const flight of flights) {
      // The flourish is intact (AC2): each winner's card travels to its own
      // side's VP counter …
      expect(flight.side).toBe('player');
      expect(flight.counterX).toBe(renderer.playerVpText.x);
      // … as a disposable copy, never the surviving board sprite (AC1): the
      // copy shrinks away on landing while the survivor stays live.
      expect(flight.survivorIsFlightTarget).toBe(false);
      expect(flight.survivorLive).toBe(true);
      expect(flight.ghostDestroyedOnLanding).toBe(true);
    }

    // VP is still clearly awarded by the resolution: the slot-4 adversary win
    // scores the player's base strength (cathal-crobhdearg is strength 2).
    expect(scene.risingState.adversaryVp).toBe(adversaryVpBefore + 2);

    // Once the whole sequence settles, the surviving winners are still on the
    // board — none of them left at the end of the round (AC4: they never
    // re-appear because they never left).
    await waitForRoundSequence();
    for (const slot of [0, 1, 2, 3]) {
      const survivor = renderer.findBoardCard('player', slot);
      expect(survivor?.active).toBe(true);
      expect(survivor?.getData('cardId')).toBe(MIDDLE);
    }
  });

  it('AC4 — the board between rounds is exactly the settled state: no survivor missing, nothing removed re-appears (RISE-0MVNPPH0L006M86F)', async () => {
    const scene = await bootScene();
    setBoardState(scene);
    const renderer = scene.boardRenderer as unknown as {
      findBoardCard(
        side: 'player' | 'adversary',
        slot: number,
      ): Phaser.GameObjects.Container | undefined;
    };

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);
    await waitForRoundSequence();

    // The auto adversary round's placement is the first board action after
    // the resolution and repaints the board. What the player reads now is
    // exactly the settled state: one live sprite per occupied side/slot and
    // none for a slot the state holds empty — so no survivor is missing and
    // nothing the resolution removed has been reintroduced.
    const state = scene.risingState;
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      const playerPlacement = topOfStack(state.board, slot, 'player');
      const playerSprite = renderer.findBoardCard('player', slot);
      if (playerPlacement) {
        expect(playerSprite?.active).toBe(true);
        expect(playerSprite?.getData('cardId')).toBe(playerPlacement.spiritId);
      } else {
        expect(playerSprite).toBeUndefined();
      }
      const adversaryPlacement = topOfStack(state.board, slot, 'adversary');
      const adversarySprite = renderer.findBoardCard('adversary', slot);
      if (adversaryPlacement) {
        expect(adversarySprite?.active).toBe(true);
        expect(adversarySprite?.getData('cardId')).toBe(adversaryPlacement.adversaryId);
      } else {
        expect(adversarySprite).toBeUndefined();
      }
    }
  });

  it('AC1 — the resolution presentation runs reveal → flight → settle with VP counters reflecting the award (sequenced controller)', async () => {
    const scene = await bootScene();
    setBoardState(scene);
    const renderer = scene.boardRenderer as unknown as {
      playerVpText: { text: string };
      adversaryVpText: { text: string };
      getFaceOffIndications(): ReadonlyMap<number, unknown>;
    };
    const vpTextBefore = renderer.playerVpText.text;

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    // The VP counter (score) reflects the award once the resolution settles —
    // the presentation never gates the state (AC3: fire-and-forget).
    expect(scene.risingState.phase).not.toBe('board-resolution');
    expect(scene.risingState.gameOver).toBe(false);
    // Ties score nothing for the player; the adversarial slot-4 win scores 1.
    expect(scene.risingState.adversaryVp).toBeGreaterThan(0);
    expect(renderer.adversaryVpText.text).toContain(`${scene.risingState.adversaryVp}`);

    // The whole gated reveal→flight→landing window elapses: the indication
    // is gone and the board has no lingering resolved-slot sprites.
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);
    await waitForRoundSequence();
    expect(renderer.getFaceOffIndications().size).toBe(0);
    // The VP total remained correct after the presentation settled.
    expect(renderer.adversaryVpText.text).toContain(`${scene.risingState.adversaryVp}`);
    expect(renderer.playerVpText.text).toBe(vpTextBefore);
  });

  it('AC1 — the face-off results reveal one slot at a time, not all at once (re-paced)', async () => {
    const scene = await bootScene();
    setBoardState(scene);
    const renderer = scene.boardRenderer as unknown as {
      getFaceOffIndications(): ReadonlyMap<number, unknown>;
    };

    // Capture the gated timeline's beats instead of letting them run, so the
    // sequential pacing can be asserted deterministically (no wall-clock race
    // with the scene timer). The real click still commits the resolution
    // synchronously and schedules every beat through `scene.time.delayedCall`.
    const beats: Array<{ offset: number; run: () => void }> = [];
    const time = scene.time as unknown as {
      delayedCall(offset: number, fn: () => void): unknown;
    };
    const originalDelayedCall = time.delayedCall;
    time.delayedCall = ((offset: number, fn: () => void) => {
      beats.push({ offset, run: fn });
      return {} as unknown;
    }) as typeof time.delayedCall;
    try {
      scene.turnController.handleHandCardClick(0);
      expect(
        scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1).legal,
      ).toBe(true);
    } finally {
      time.delayedCall = originalDelayedCall;
    }

    // Nothing is painted at the resolution commit: the reveal is gated
    // (RISE-0MVCFXSLO003GV6K).
    expect(renderer.getFaceOffIndications().size).toBe(0);

    // Walk the beats in chronological order: each slot's reveal beat adds
    // exactly one more readable battle, so the five results play out across
    // the reveal window instead of flashing up together.
    const revealOffsets = Array.from(
      { length: BOARD_SLOT_COUNT },
      (_, index) =>
        RISING_END_ROUND_REVEAL_OFFSET +
        index * RISING_END_ROUND_SLOT_REVEAL_INTERVAL,
    );
    const countsAfterReveal: number[] = [];
    const sortedBeats = beats.sort((a, b) => a.offset - b.offset);
    let beatIndex = 0;
    while (beatIndex < sortedBeats.length) {
      const offset = sortedBeats[beatIndex].offset;
      // Fire every beat scheduled at this offset (the SFX beat shares the
      // first reveal offset), then record the painted battles once.
      while (
        beatIndex < sortedBeats.length &&
        sortedBeats[beatIndex].offset === offset
      ) {
        sortedBeats[beatIndex].run();
        beatIndex += 1;
      }
      if (revealOffsets.includes(offset)) {
        countsAfterReveal.push(renderer.getFaceOffIndications().size);
      }
    }
    expect(countsAfterReveal).toEqual([1, 2, 3, 4, 5]);

    // After the fly-in beat the overlay is cleared and the round released.
    expect(renderer.getFaceOffIndications().size).toBe(0);
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
  });

  it('AC7/AC2 — one attack beat per contested slot in slot order, and each winner returns to rest before the fly-in', async () => {
    const scene = await bootScene();
    setBoardState(scene, {
      board: boardWithSurvivingWinners(),
      hand: ['roger-casement'],
    });
    const animator = scene.animator as unknown as {
      attackCard(options: {
        attacker: Phaser.GameObjects.Container;
        target: { x: number; y: number };
        onComplete?: () => void;
      }): void;
    };

    // Record the real attack beats (the spy calls through) so both their order
    // and the sprites they move stay observable without stopping the sequence.
    //
    // Each record also captures the beat's **own completion signal** —
    // `attackCard`'s `onComplete`, documented as firing "once the winner is back
    // at rest and the stroke is destroyed" — and the winner's coordinates at
    // that instant. The beats run on the delta-clamped scene clock, so on a
    // starved host a single frame can carry a whole beat: polling the sprite's
    // coordinates for exact rest can miss the window entirely (the sequence has
    // already moved on), which is the observed cause of
    // RISE-0MVS94EDD005W6R4. Sampling at the signal removes that race.
    const attacks: Array<{
      slotIndex: number;
      side: string;
      attacker: Phaser.GameObjects.Container;
      rest: { x: number; y: number };
      target: { x: number; y: number };
      settled: boolean;
      returnedTo?: { x: number; y: number };
    }> = [];
    const originalAttack = animator.attackCard;
    const attackSpy = vi.spyOn(animator, 'attackCard');
    attackSpy.mockImplementation((options) => {
      const record: (typeof attacks)[number] = {
        slotIndex: options.attacker.getData('boardSlot') as number,
        side: options.attacker.getData('boardSide') as string,
        attacker: options.attacker,
        rest: { x: options.attacker.x, y: options.attacker.y },
        target: options.target,
        settled: false,
      };
      attacks.push(record);
      const callerOnComplete = options.onComplete;
      originalAttack.call(animator, {
        ...options,
        onComplete: () => {
          try {
            callerOnComplete?.();
          } finally {
            record.returnedTo = { x: options.attacker.x, y: options.attacker.y };
            record.settled = true;
          }
        },
      });
    });

    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1).legal).toBe(true);

    const resolution = scene.turnController.lastResolution;
    expect(resolution?.faceOffs).toHaveLength(BOARD_SLOT_COUNT);
    const contested = [...(resolution?.faceOffs ?? [])].sort(
      (a, b) => a.slotIndex - b.slotIndex,
    );

    // Pacing guarantee asserted from the exported constants (no timing race):
    // every contested beat, the last slot included, is scheduled to finish
    // before the winning-card fly-in, so the fight is always seen first.
    const lastContestedSlot = Math.max(...contested.map((battle) => battle.slotIndex));
    expect(
      attackBeatOffset(lastContestedSlot) + RISING_ATTACK_BEAT_DURATION,
    ).toBeLessThanOrEqual(RISING_END_ROUND_FLY_IN_OFFSET);

    // Each contested pair's beat is issued exactly once: poll for the beat
    // count (completion-driven — the beats run on the delta-clamped Phaser
    // clock, so a fixed wall-clock window races a starved host).
    expect(await waitUntil(() => attacks.length === BOARD_SLOT_COUNT)).toBe(true);
    expect(attacks.map((attack) => attack.slotIndex)).toEqual(
      contested.map((battle) => battle.slotIndex),
    );

    // Each beat is issued against the winner's sprite, aimed at the losing
    // card's centre (player cards render below the slot centre, adversary
    // above), and lands one attack beat after the beat's own offset.
    const slotCentres = scene.boardRenderer.boardSlots();
    attacks.forEach((attack, index) => {
      const battle = contested[index];
      const centre = slotCentres[battle.slotIndex];
      expect(attack.side).toBe(battle.winner);
      expect(attack.rest).toEqual({
        x: centre.x,
        y:
          centre.y +
          (battle.winner === 'player'
            ? RISING_BOARD_CARD_OFFSET
            : -RISING_BOARD_CARD_OFFSET),
      });
      expect(attack.target).toEqual({
        x: centre.x,
        y:
          centre.y +
          (battle.loser === 'player'
            ? RISING_BOARD_CARD_OFFSET
            : -RISING_BOARD_CARD_OFFSET),
      });
    });

    // The first winner is back at its rest position while the later pairs and
    // the fly-in are still to come (AC2: the attack returns to rest)…
    //
    // This waits on the beat's own completion signal and asserts the position
    // *sampled at that signal* (see the spy above). Polling live coordinates
    // here raced the delta-clamped clock: on a starved host the poll could first
    // run after the beat had already finished and the sequence moved past rest
    // (RISE-0MVS94EDD005W6R4).
    const first = attacks[0];
    expect(await waitUntil(() => first.settled)).toBe(true);
    // Compared with a float tolerance: the withdraw tween interpolates, so the
    // final frame can land a rounding error from the captured rest point. A
    // sub-pixel difference is the same observable outcome as an exact one.
    expect(first.returnedTo).toBeDefined();
    expect(first.returnedTo?.x).toBeCloseTo(first.rest.x, 3);
    expect(first.returnedTo?.y).toBeCloseTo(first.rest.y, 3);
    // …and each beat ends exactly when its own slot's panel reveals, well
    // before the fly-in (derived constants only — no hardcoded window).
    const firstRevealOffset =
      RISING_END_ROUND_REVEAL_OFFSET +
      first.slotIndex * RISING_END_ROUND_SLOT_REVEAL_INTERVAL;
    expect(attackBeatOffset(first.slotIndex) + RISING_ATTACK_BEAT_DURATION).toBe(
      firstRevealOffset,
    );
    expect(firstRevealOffset).toBeLessThan(RISING_END_ROUND_FLY_IN_OFFSET);

    attackSpy.mockRestore();
    await waitForRoundSequence();
  });

  it('AC4/AC3 — every contested loser survives the repaint, is present at its beat, then is destroyed; nothing lingers', async () => {
    const scene = await bootScene();
    setBoardState(scene);
    type Side = 'player' | 'adversary';
    const renderer = scene.boardRenderer as unknown as {
      detachBoardCard(side: Side, slotIndex: number): Phaser.GameObjects.Container | undefined;
      findBoardCard(side: Side, slotIndex: number): unknown;
    };
    const animator = scene.animator as unknown as {
      splitAndDissolveCard(options: { target: Phaser.GameObjects.Container }): void;
    };

    // Capture the detach seam (it calls through) so the very containers that
    // survive the repaint can be tracked to their own beats.
    const losers: Array<{
      side: Side;
      slotIndex: number;
      sprite: Phaser.GameObjects.Container;
    }> = [];
    const originalDetach = renderer.detachBoardCard;
    const detachSpy = vi.spyOn(renderer, 'detachBoardCard');
    detachSpy.mockImplementation((side, slotIndex) => {
      const sprite = originalDetach.call(renderer, side, slotIndex);
      if (sprite) losers.push({ side, slotIndex, sprite });
      return sprite;
    });

    // Observe each split at the moment it is issued (call-through).
    const splits: Array<{ target: Phaser.GameObjects.Container; activeAtCall: boolean; alphaAtCall: number }> = [];
    const originalSplit = animator.splitAndDissolveCard;
    const splitSpy = vi.spyOn(animator, 'splitAndDissolveCard');
    splitSpy.mockImplementation((options) => {
      splits.push({
        target: options.target,
        activeAtCall: options.target.active,
        alphaAtCall: options.target.alpha,
      });
      originalSplit.call(animator, options);
    });

    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1).legal).toBe(true);

    // AC4 — each contested loser survived the resolution repaint: detached
    // from the tracked board sprite set, still live at full opacity, and no
    // longer part of the repainted board.
    expect(losers).toHaveLength(BOARD_SLOT_COUNT);
    for (const loser of losers) {
      expect(loser.sprite.active).toBe(true);
      expect(loser.sprite.alpha).toBe(1);
      expect(renderer.findBoardCard(loser.side, loser.slotIndex)).toBeUndefined();
    }

    await waitForRoundSequence();

    // AC3 — each loser was split while still present (its own beat, not the
    // sequence-start sweep), once each, and destroyed with it.
    expect(splits).toHaveLength(losers.length);
    for (const split of splits) {
      expect(split.activeAtCall).toBe(true);
      expect(split.alphaAtCall).toBe(1);
      expect(losers.some((loser) => loser.sprite === split.target)).toBe(true);
    }
    for (const loser of losers) {
      expect(loser.sprite.active).toBe(false);
    }

    // No halves (depth face-off − 1) and no slash strokes or indications
    // (depth face-off) linger once the sequence has settled.
    const lingering = scene.children.list.filter(
      (child) =>
        child.depth === RISING_FACE_OFF_DEPTH ||
        child.depth === RISING_FACE_OFF_DEPTH - 1,
    );
    expect(lingering).toHaveLength(0);

    detachSpy.mockRestore();
    splitSpy.mockRestore();
  });

  it('AC7 — the gated release still lands at RISING_END_ROUND_TOTAL_MS while the fight beats play', async () => {
    const scene = await bootScene();
    // Both decks out: the resolution is match-ending, so the game-over modal is
    // the observable gate release.
    setBoardState(scene, { drawDeck: [], adversaryDeck: [] });

    // Record every beat the resolution schedules (the wrapper calls through,
    // so the real gated timeline still runs).
    const offsets: number[] = [];
    const time = scene.time as unknown as {
      delayedCall(offset: number, fn: () => void): unknown;
    };
    const originalDelayedCall = time.delayedCall;
    time.delayedCall = ((offset: number, fn: () => void) => {
      offsets.push(offset);
      return originalDelayedCall.call(time, offset, fn);
    }) as typeof time.delayedCall;
    try {
      scene.turnController.handleHandCardClick(0);
      expect(scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1).legal).toBe(true);
    } finally {
      time.delayedCall = originalDelayedCall;
    }

    // The rules settled at once, but the modal is held by the gate (AC7).
    expect(scene.risingState.gameOver).toBe(true);
    expect(scene.gameOverOverlay).toBeNull();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);

    // The release is the derived final offset, and every fight beat sits
    // strictly inside the gated window — no test-side hardcoded timing.
    expect(Math.max(...offsets)).toBe(RISING_END_ROUND_RELEASE_OFFSET);
    const resolution = scene.turnController.lastResolution;
    expect(resolution?.faceOffs).toHaveLength(BOARD_SLOT_COUNT);
    for (const battle of resolution?.faceOffs ?? []) {
      expect(attackBeatOffset(battle.slotIndex)).toBeLessThan(
        RISING_END_ROUND_RELEASE_OFFSET,
      );
      expect(
        splitBeatOffset(battle.slotIndex) + RISING_SPLIT_AND_DISSOLVE_DURATION,
      ).toBeLessThanOrEqual(RISING_END_ROUND_RELEASE_OFFSET);
    }

    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
    expect(scene.gameOverOverlay?.visible).toBe(true);
  });

  it('AC8 — under reduced motion the loser is hidden at once, the winner never moves and no fight tween is scheduled', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    const animator = scene.animator as unknown as {
      reducedMotion: boolean;
      attackCard(options: { attacker: Phaser.GameObjects.Container }): void;
      splitAndDissolveCard(options: { target: Phaser.GameObjects.Container }): void;
    };
    expect(animator.reducedMotion).toBe(true);
    // Every contested winner survives, so the reduced-motion path still issues
    // one attack and one split per slot.
    setBoardState(scene, {
      board: boardWithSurvivingWinners(),
      hand: ['roger-casement'],
    });

    // Record the fight beats (call-through) and every tween they schedule.
    const attacks: Array<{
      attacker: Phaser.GameObjects.Container;
      rest: { x: number; y: number };
    }> = [];
    const originalAttack = animator.attackCard;
    const attackSpy = vi.spyOn(animator, 'attackCard');
    attackSpy.mockImplementation((options) => {
      attacks.push({
        attacker: options.attacker,
        rest: { x: options.attacker.x, y: options.attacker.y },
      });
      originalAttack.call(animator, options);
    });

    const splits: Array<{ target: Phaser.GameObjects.Container; activeAfter: boolean }> = [];
    const originalSplit = animator.splitAndDissolveCard;
    const splitSpy = vi.spyOn(animator, 'splitAndDissolveCard');
    splitSpy.mockImplementation((options) => {
      originalSplit.call(animator, options);
      splits.push({ target: options.target, activeAfter: options.target.active });
    });

    const tweens: Array<{ targets: unknown }> = [];
    const tweenManager = scene.tweens as unknown as {
      add(config: { targets?: unknown }): unknown;
    };
    const originalAdd = tweenManager.add;
    const tweenSpy = vi.spyOn(tweenManager, 'add');
    tweenSpy.mockImplementation((config) => {
      tweens.push({ targets: config.targets });
      return originalAdd.call(tweenManager, config);
    });

    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1).legal).toBe(true);
    tweenSpy.mockRestore();

    // Every beat collapsed onto the resolution tick: the gate is already
    // clear, the fight played synchronously, and each loser was destroyed the
    // instant its split was issued (no travel, no dissolve tween — AC8).
    expect(attacks).toHaveLength(BOARD_SLOT_COUNT);
    expect(splits).toHaveLength(BOARD_SLOT_COUNT);
    for (const split of splits) {
      expect(split.activeAfter).toBe(false);
    }
    for (const attack of attacks) {
      expect(attack.attacker.x).toBe(attack.rest.x);
      expect(attack.attacker.y).toBe(attack.rest.y);
    }
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
    // The face-off overlay still resolves and clears on the same tick, and the
    // settled outcome is unchanged (the same clock as the animated path).
    const renderer = scene.boardRenderer as unknown as {
      getFaceOffIndications(): ReadonlyMap<number, unknown>;
    };
    expect(renderer.getFaceOffIndications().size).toBe(0);
    // One step cap per board: 1169 + 300 = 1469 (the resolution advances the
    // clock by at most CONFIRMED_CLOCK_MAX_STEP_YEARS).
    expect(scene.risingState.clock).toBe(1169 + CONFIRMED_CLOCK_MAX_STEP_YEARS);

    // No tween targeted a fight object: no winner lunge (attacker), no split
    // travel (half container) and no dissolve (the same halves).
    const fightTargets = tweens.filter((tween) => {
      const targets = Array.isArray(tween.targets) ? tween.targets : [tween.targets];
      return targets.some((target) => {
        const gameObject = target as Phaser.GameObjects.GameObject | undefined;
        if (!gameObject) return false;
        if (attacks.some((attack) => attack.attacker === gameObject)) return true;
        return (
          typeof gameObject.depth === 'number' &&
          gameObject.depth >= RISING_FACE_OFF_DEPTH - 1
        );
      });
    });
    expect(fightTargets).toHaveLength(0);

    attackSpy.mockRestore();
    splitSpy.mockRestore();
    localStorage.removeItem('tce-ui-reduced-motion');
  });

  it('AC4 — reduced motion resolves the board instantaneously: cards snap/hide, indication still appears, same end state (reduced-motion feature)', async () => {
    // The scene reads the preference at boot from localStorage.
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    const animator = scene.turnController.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);
    const renderer = scene.boardRenderer as unknown as {
      getFaceOffIndications(): ReadonlyMap<number, unknown>;
      playerVpText: { text: string };
      adversaryVpText: { text: string };
    };
    const playerVpBefore = scene.risingState.playerVp;
    const adversaryVpBefore = scene.risingState.adversaryVp;
    setBoardState(scene);

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    // AC4 — same settled end state as the animated path: slot-4 adversary win
    // scores the player's base strength (cathal-crobhdearg is strength 2), the
    // clock advances, no phase/busy state remains.
    expect(scene.risingState.phase).not.toBe('board-resolution');
    expect(scene.risingState.adversaryVp).toBe(adversaryVpBefore + 2);
    expect(scene.risingState.playerVp).toBe(playerVpBefore);
    expect(renderer.adversaryVpText.text).toContain(`${scene.risingState.adversaryVp}`);

    // AC3 — the static indication still appeared (it is info, not movement);
    // the reveal is instant under reduced motion, so by the time we assert
    // the board has moved on, no overlay may linger.
    const rendererIndications = renderer.getFaceOffIndications();
    expect(rendererIndications.size).toBe(0);

    // AC1/AC2 — the SFX beats are scheduled fire-and-forget even with no
    // travel (the animator's reduced-motion unit tests assert the snap); the
    // resolution did not wait on the flight timeline.
    expect(scene.risingState.gameOver).toBe(false);
    localStorage.removeItem('tce-ui-reduced-motion');
  });

  it('AC5 — under reduced motion the collapsed VP flight still never destroys a surviving winner (RISE-0MVNPPH0L006M86F)', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    const animator = scene.turnController.animator as unknown as {
      reducedMotion: boolean;
      flyToVpCounter(
        target: Phaser.GameObjects.Container,
        destination: { x: number; y: number },
        onComplete?: () => void,
      ): void;
    };
    expect(animator.reducedMotion).toBe(true);
    const renderer = scene.boardRenderer as unknown as {
      findBoardCard(
        side: 'player' | 'adversary',
        slot: number,
      ): Phaser.GameObjects.Container | undefined;
    };
    setBoardState(scene);

    // Call through to the real reduced-motion flight (it snaps the copy away
    // on the same tick) and check the survivor the instant it has landed.
    const checks: Array<{
      slot: number;
      survivorLive: boolean;
      ghostDestroyed: boolean;
    }> = [];
    const originalFly = animator.flyToVpCounter;
    const flightSpy = vi
      .spyOn(animator, 'flyToVpCounter')
      .mockImplementation((target, destination, onComplete) => {
        // Read the copy's identity before the real reduced-motion flight
        // destroys it, then let the real path run.
        const side = target.getData('vpFlightSide') as 'player' | 'adversary';
        const slot = Number(target.getData('vpFlightSlot'));
        originalFly.call(animator, target, destination, onComplete);
        const survivor = renderer.findBoardCard(side, slot);
        checks.push({
          slot,
          survivorLive: Boolean(survivor && survivor.active && survivor.visible),
          ghostDestroyed: target.active === false,
        });
      });

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);
    flightSpy.mockRestore();
    localStorage.removeItem('tce-ui-reduced-motion');

    // Every beat collapsed onto the resolution tick, so every flight has
    // already landed: the disposable copies are gone and each flying winner's
    // board sprite survived the instant flight.
    expect(checks.map((check) => check.slot)).toEqual([0, 1, 2, 3]);
    for (const check of checks) {
      expect(check.survivorLive).toBe(true);
      expect(check.ghostDestroyed).toBe(true);
    }
  });

  it('AC3 — decks running out ends the match with the game-over modal', async () => {
    const scene = await bootScene();
    setBoardState(scene, { drawDeck: [], adversaryDeck: [] });

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    // The rules state settles immediately (AC2): the match is decided…
    expect(scene.risingState.phase).toBe('game-over');
    expect(scene.risingState.gameOver).toBe(true);
    // …but the game-over modal waits for the final beat of the gated
    // presentation, so the deciding face-offs stay readable first (AC3).
    expect(scene.gameOverOverlay).toBeNull();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);

    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
    expect(scene.gameOverOverlay?.visible).toBe(true);
  });

  // ── Centred game-over modal acceptance specs (RISE-0MVOIYA7M005Q5VK) ──
  //
  // Pins the producer's centred-modal requirements: the specs started life as
  // red, expected-failure specs (`it.fails`, the autosave/resume precedent
  // RISE-0MV5QQZDD00112QN) in the test-first slice, and the implementation
  // slice (RISE-0MVOIYNGK007FGO8) turned them green by rendering the modal
  // through the shared centred overlay, so they are plain `it` specs now. Each
  // spec drives the real gated end-of-round sequence to a visible game-over
  // modal (reusing `setBoardState` + `waitForRoundSequence`) and asserts
  // observable geometry and interactivity — never implementation shape.

  /**
   * Every game object inside the modal's public root (`gameOverOverlay`),
   * depth-first. The shared overlay's backdrop, box, copy and action controls
   * are mounted under this root, so the specs can assert on them without
   * depending on how the scene lays them out.
   */
  function overlayContents(scene: TheRisingScene): Phaser.GameObjects.GameObject[] {
    const pending: Phaser.GameObjects.GameObject[] = scene.gameOverOverlay
      ? [scene.gameOverOverlay]
      : [];
    const found: Phaser.GameObjects.GameObject[] = [];
    while (pending.length > 0) {
      const node = pending.pop() as Phaser.GameObjects.GameObject;
      found.push(node);
      const children = (node as unknown as { list?: Phaser.GameObjects.GameObject[] }).list;
      if (Array.isArray(children)) pending.push(...children);
    }
    return found;
  }

  /** The overlay's text elements (title, detail, totals and action labels). */
  function overlayTexts(scene: TheRisingScene): Phaser.GameObjects.Text[] {
    return overlayContents(scene).filter(
      (object): object is Phaser.GameObjects.Text =>
        object instanceof Phaser.GameObjects.Text,
    );
  }

  /** The overlay's rectangles (the full-viewport backdrop and any dialog box). */
  function overlayBoxes(scene: TheRisingScene): Phaser.GameObjects.Rectangle[] {
    return overlayContents(scene).filter(
      (object): object is Phaser.GameObjects.Rectangle =>
        object instanceof Phaser.GameObjects.Rectangle,
    );
  }

  it(
    'AC1 (parent) — the game-over backdrop and box sit centred on the viewport with all copy inside it',
    async () => {
      const scene = await bootScene();
      setBoardState(scene, { drawDeck: [], adversaryDeck: [] });
      scene.turnController.handleHandCardClick(0);
      expect(scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1).legal).toBe(true);

      // The gated end-of-round sequence must release before the modal shows.
      await waitForRoundSequence();
      expect(scene.gameOverOverlay?.visible).toBe(true);

      const boxes = overlayBoxes(scene);
      expect(boxes.length).toBeGreaterThan(0);

      // The full-viewport backdrop is centred: its centre equals the logical
      // viewport centre GAME_W/2, GAME_H/2.
      const backdrop = boxes.reduce((largest, box) =>
        box.displayWidth * box.displayHeight >
          (largest?.displayWidth ?? 0) * (largest?.displayHeight ?? 0)
          ? box
          : (largest as Phaser.GameObjects.Rectangle),
      boxes[0]);
      expect(backdrop.displayWidth).toBeCloseTo(GAME_W, 0);
      expect(backdrop.displayHeight).toBeCloseTo(GAME_H, 0);
      // Phaser 4's `getBounds()` returns a plain {x, y, width, height}
      // rectangle object (no geometry helpers), so compute the centre
      // directly.
      const backdropBounds = backdrop.getBounds();
      const backdropCentre = {
        x: backdropBounds.x + backdropBounds.width / 2,
        y: backdropBounds.y + backdropBounds.height / 2,
      };
      expect(backdropCentre.x).toBeCloseTo(GAME_W / 2, 0);
      expect(backdropCentre.y).toBeCloseTo(GAME_H / 2, 0);

      // Any dialog panel under the copy is centred too.
      for (const panel of boxes.filter(
        (box) => box !== backdrop && box.displayWidth >= 100,
      )) {
        const panelBounds = panel.getBounds();
        const panelCentre = {
          x: panelBounds.x + panelBounds.width / 2,
          y: panelBounds.y + panelBounds.height / 2,
        };
        expect(panelCentre.x).toBeCloseTo(GAME_W / 2, 0);
        expect(panelCentre.y).toBeCloseTo(GAME_H / 2, 0);
      }

      // The title, detail and VP-total text are fully inside the 1280×720
      // visible area.
      const texts = overlayTexts(scene);
      expect(texts.length).toBeGreaterThanOrEqual(3);
      for (const text of texts) {
        const bounds = text.getBounds();
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.top).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(GAME_W);
        expect(bounds.bottom).toBeLessThanOrEqual(GAME_H);
      }

      // The copy is the end-state result: the end-state detail and both VP
      // totals are displayed.
      const shown = texts.map((text) => text.text).join('\n');
      expect(shown).toContain(risingEndStateCopy(scene.risingState));
      expect(shown).toMatch(/VP/i);
      expect(shown).toContain(String(scene.risingState.playerVp));
      expect(shown).toContain(String(scene.risingState.adversaryVp));
    },
  );

  it(
    'AC2 (parent) — the game-over modal offers a visible, hit-testable [ Play Again ] / [ Menu ] action',
    async () => {
      const scene = await bootScene();
      setBoardState(scene, { drawDeck: [], adversaryDeck: [] });
      scene.turnController.handleHandCardClick(0);
      expect(scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1).legal).toBe(true);

      await waitForRoundSequence();
      expect(scene.gameOverOverlay?.visible).toBe(true);

      // The shared overlay renders both [ Play Again ] and [ Menu ], each a
      // real interactive control (Phaser input enabled).
      const actionLabel = /\[?\s*(play again|menu)\s*\]?/i;
      const actions = overlayTexts(scene).filter(
        (text) => actionLabel.test(text.text) && text.input?.enabled === true,
      );
      expect(actions.length).toBeGreaterThan(0);

      // Every action is fully on-screen, so a player can always reach one.
      for (const action of actions) {
        const bounds = action.getBounds();
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.top).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(GAME_W);
        expect(bounds.bottom).toBeLessThanOrEqual(GAME_H);
      }

      // A real DOM pointer event on [ Play Again ] must reach the control and
      // start a fresh match (producer decision, 2026-10-26: Play Again always
      // starts a fresh match, in every mode). Reaching it is proven by the
      // observable outcome: the modal is dismissed and the scene is no longer
      // in a finished game.
      const playAgain = actions.find((action) => /play again/i.test(action.text));
      expect(playAgain).toBeDefined();
      let dispatchError: unknown = null;
      // The overlay is still animating in when the action bounds are read, so a
      // single synthetic click can land off-target on a CPU-starved host and the
      // modal stays up (intermittent gate failure, RISE-0MVQ9A2BR007U21V;
      // re-aim while the entrance animation settles, RISE-0MVR1FHM6009QUL4).
      // The observable outcome below still gates the assertions: a Play Again
      // that never dismisses the overlay fails either way.
      for (let attempt = 0; attempt < 4 && scene.gameOverOverlay !== null; attempt += 1) {
        const fresh = overlayTexts(scene).find(
          (text) => /play again/i.test(text.text) && text.input?.enabled === true,
        );
        if (!fresh) {
          break; // the first click already dismissed the overlay
        }
        const freshBounds = fresh.getBounds();
        try {
          await dispatchClick(scene, freshBounds.centerX, freshBounds.centerY);
        } catch (error) {
          dispatchError = error;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      expect(dispatchError).toBeNull();
      // The Play Again handler tears down and rebuilds the whole session, so on
      // a CPU-starved host a game frame can outlive the fixed sleeps inside
      // `dispatchClick`; poll for the observable outcome instead of asserting
      // synchronously against a wall-clock race (RISE-0MVQ9A2BR007U21V).
      await waitForCondition(
        () => scene.gameOverOverlay === null && scene.risingState.gameOver === false,
        SCENE_WAIT_WALL_LIMIT_MS,
      );
      expect(scene.gameOverOverlay).toBeNull();
      expect(scene.risingState.gameOver).toBe(false);
    },
  );

  it('AC4 — one undo reverses the compound board resolution, restoring board, VP and clock exactly', async () => {
    const scene = await bootScene();
    const before = setBoardState(scene);
    // Snapshot the pre-play board and totals so the undo can be compared.
    const boardBefore = structuredClone(before.board);
    const playerVpBefore = before.playerVp;
    const adversaryVpBefore = before.adversaryVp;
    const clockBefore = before.clock;

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    // The resolution moved the state (the clock advanced, the board swept)
    // immediately — the rules settle is never gated (AC2).
    expect(scene.risingState.clock).toBe(1198);
    expect(scene.risingState).not.toEqual(before);

    // AC3 — undo is refused while the end-of-round presentation plays; it
    // re-enables once the final beat releases the round (the auto adversary
    // turn then begins the next board).
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);
    expect(scene.turnController.undo()).toBe(false);
    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);

    // A single undo restores the pre-play board, VP and clock exactly.
    const undone = scene.turnController.undo();
    expect(undone).toBe(true);
    expect(scene.risingState.board).toEqual(boardBefore);
    expect(scene.risingState.playerVp).toBe(playerVpBefore);
    expect(scene.risingState.adversaryVp).toBe(adversaryVpBefore);
    expect(scene.risingState.clock).toBe(clockBefore);
    expect(scene.risingState.hand).toContain('cathal-crobhdearg');
  });

  it('AC4 — redo replays the gated resolution sequence deterministically', async () => {
    const scene = await bootScene();
    setBoardState(scene);

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(BOARD_SLOT_COUNT - 1);
    expect(placed.legal).toBe(true);

    // Let the first gated sequence complete, then undo to the pre-play state.
    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
    expect(scene.turnController.undo()).toBe(true);

    // The redo re-runs the same gated sequence: the presentation gate re-arms
    // synchronously with the resolution commit, then releases on the final
    // beat again, returning the identical resolved state (AC4).
    expect(scene.turnController.redo()).toBe(true);
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);
    expect(scene.risingState.clock).toBe(1198);
    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
    expect(scene.risingState.clock).toBe(1198);
    expect(scene.risingState.adversaryVp).toBeGreaterThan(0);
  });
});

// ── Retired mechanics (AC5) ───────────────────────────────

describe('TheRisingScene retired mechanics (F9, AC5)', () => {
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
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  it('AC5 — the conversation, Memory/Insight, timeline and Spirit Row are gone', async () => {
    const scene = await bootScene();

    // State: the v4 schema carries none of the retired fields.
    for (const retired of ['timeline', 'adversaryTimeline', 'memory', 'insight', 'spiritRow'] as const) {
      expect(retired in scene.risingState).toBe(false);
    }

    // Renderer: no Memory/Insight HUD band, no market view.
    const renderer = scene.boardRenderer as unknown as {
      memoryText?: unknown;
      insightText?: unknown;
      marketView?: unknown;
      timelineView?: unknown;
    };
    expect(renderer.memoryText).toBeUndefined();
    expect(renderer.insightText).toBeUndefined();
    expect(renderer.marketView).toBeUndefined();
    expect(renderer.timelineView).toBeUndefined();
  });
});

// ── Grace turn: side-full trigger (RISE-0MVCUDRE005G9B6, AC6/AC8) ──

describe('TheRisingScene grace turn interaction (AC6/AC8, RISE-0MVCUDRE005G9B6)', () => {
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
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  async function waitForRoundSequence(): Promise<void> {
    // Same completion-driven wait as the AC3 site above: poll for the gate
    // release rather than sleeping a fixed window, which races a starved host
    // (RISE-0MVDZIAIC001619J, RISE-0MVK155EU0030ZP6).
    const scene = game?.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene | undefined;
    if (!scene) return;
    await waitForCondition(
      () => !scene.turnController.isResolutionSequencePlaying,
      SCENE_WAIT_WALL_LIMIT_MS,
    );
  }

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

  /**
   * A board one player grace placement away from a **fill-triggered**
   * resolution: the adversary side is fully full (strongbow 2/1176 in slots
   * 0-2 and henry-ii 3/1189 in slots 3-4), the player side holds three cards
   * (EARLIEST 1/1171 in slots 0-2, rewritten chronologically for
   * RISE-0MVLJDUTM006NQIL AC6 so the grace play of LATEST d. 1188 into slot 3
   * keeps the **shared** timeline non-decreasing) and one hand card. The
   * player's grace placement at slot 3 leaves slot 4
   * **adversary-unopposed**, so the fill-triggered resolution auto-wins it.
   */
  function graceBoard(): BoardSlot[] {
    const slots: BoardSlot[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      slots.push({
        // EARLIEST (d. 1171) so the grace play of LATEST (d. 1188) into slot 3
        // keeps the shared timeline non-decreasing: strongbow (d. 1176) sits
        // left of the candidate and henry-ii (d. 1189) right of it
        // (RISE-0MVLJDUTM006NQIL, AC6; shared timeline
        // RISE-0MVNZXRMZ001EZTC).
        player:
          slot < 3
            ? [{ spiritId: EARLIEST, eraId: 'norman-lordship', year: 1110 }]
            : [],
        adversary:
          slot < 3
            ? [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }]
            : [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }],
      });
    }
    return slots;
  }

  function setGraceState(
    scene: TheRisingScene,
    overrides: Partial<RisingState> = {},
  ): RisingState {
    const state = sessionState({
      phase: 'grace',
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
      adversaryDeck: ['robert-fitzstephen'],
      board: graceBoard(),
      ...overrides,
    });
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  it('AC6/AC8 — the player grace turn rejects the draw and accepts one placement that triggers the fill-triggered resolution (auto-win, VP, clock)', async () => {
    const scene = await bootScene();
    const before = setGraceState(scene);
    const layout = scene.boardRenderer.getLayout();

    // The grace turn is placement-only: a draw is rejected with clear
    // feedback and leaves the hand/deck untouched — both via the handler and
    // a real pointer click on the draw deck (AC6/AC8).
    const rejected = scene.turnController.handleDrawCard();
    expect(rejected.legal).toBe(false);
    expect(rejected.reason ?? '').toContain('placement-only');
    expect(scene.risingState.hand).toEqual([LATEST]);
    expect(scene.risingState.drawDeck).toEqual(['art-macmurrough-kavanagh']);

    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);
    expect(scene.risingState.hand).toEqual([LATEST]);
    expect(scene.risingState.drawDeck).toEqual(['art-macmurrough-kavanagh']);

    // A placement is accepted: select the hand card and place it at slot 3.
    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const placed = scene.turnController.handleBoardSlotClick(3);
    expect(placed.legal).toBe(true);
    // The placement committed (the hand card left the hand and the state
    // records the placed spirit); the board itself then resolves immediately,
    // and the death sweep may remove cards that died before the new clock.
    expect(scene.risingState.hand).not.toContain(LATEST);
    expect(scene.risingState.lastPlacedSpiritId).toBe(LATEST);

    // The resolution is **fill-triggered** (the board resolved side-full, not
    // fully-full): the controller ran the fill-triggered pipeline and the
    // rules state settled immediately.
    expect(scene.turnController.lastFillResolution).not.toBeNull();
    expect(scene.turnController.lastResolution).toBeNull();
    expect(scene.risingState.phase).not.toBe('board-resolution');
    expect(scene.risingState.gameOver).toBe(false);

    // The settled totals mirror the pure fill-triggered resolution computed
    // on the post-placement board: an unopposed adversary auto-win at slot 4
    // (scoring henry-ii's own strength) plus the contested partnerships. The
    // controller's resolution data is exactly the pure pipeline's output.
    const postPlacementBoard = before.board.map((slot, index) =>
      index === 3
        ? { ...slot, player: [{ spiritId: LATEST, eraId: 'norman-lordship', year: 1145 }] }
        : slot,
    );
    const expected = resolveFillTriggeredBoard(
      stateBoardToLoopBoard({ ...before, board: postPlacementBoard } as RisingState),
    );
    expect(scene.turnController.lastFillResolution).toEqual(expected);
    expect(scene.risingState.playerVp - before.playerVp).toBe(expected.playerVpGained);
    expect(scene.risingState.adversaryVp - before.adversaryVp).toBe(expected.adversaryVpGained);
    expect(scene.risingState.clock).toBe(
      advanceClockToLatestWinning(before.clock, expected.winningDeathYears),
    );

    // The presentation paints the auto-win (the renderer's AUTO WIN badge for
    // the unopposed adversary slot) and the VP/clock effects land exactly as
    // the pure resolution dictates.
    const autoWinSlot = expected.slots.find((outcome) => !outcome.contested && outcome.winner !== null);
    expect(autoWinSlot).toBeTruthy();
    const renderer = scene.boardRenderer as unknown as {
      getFaceOffIndications(): ReadonlyMap<number, unknown>;
    };
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);
    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
    expect(renderer.getFaceOffIndications().size).toBe(0);

    // The auto-win indicator is painted through the documented renderer
    // feedback (AUTO WIN +N VP badge) — spying records the observable
    // presentation callback without coupling to internal reveal timing.
    const paintSpy = vi.spyOn(scene.boardRenderer, 'showAutoWinIndication');
    setGraceState(scene);
    scene.turnController.handleHandCardClick(0);
    scene.turnController.handleBoardSlotClick(3);
    await waitForRoundSequence();
    expect(paintSpy).toHaveBeenCalledWith(
      autoWinSlot?.slotIndex,
      'adversary',
      autoWinSlot?.adversaryVp,
    );
  });

  it('AC1 — the unopposed auto-win winner keeps its board sprite: the fill-triggered VP flight is a copy too (RISE-0MVNPPH0L006M86F)', async () => {
    const scene = await bootScene();
    setGraceState(scene);
    const renderer = scene.boardRenderer as unknown as {
      findBoardCard(
        side: 'player' | 'adversary',
        slot: number,
      ): Phaser.GameObjects.Container | undefined;
    };
    const animator = scene.turnController.animator as unknown as {
      flyToVpCounter(
        target: Phaser.GameObjects.Container,
        destination: { x: number; y: number },
        onComplete?: () => void,
      ): void;
    };

    // Land every flight at once and observe the board from inside the flight
    // call, before the next repaint can mask a destroyed auto-win survivor.
    const flights: Array<{
      side: 'player' | 'adversary';
      slot: number;
      survivorLive: boolean;
      ghostDestroyed: boolean;
    }> = [];
    const flightSpy = vi
      .spyOn(animator, 'flyToVpCounter')
      .mockImplementation((target, _destination, onComplete) => {
        const side = target.getData('vpFlightSide') as 'player' | 'adversary';
        const slot = Number(target.getData('vpFlightSlot'));
        const survivor = renderer.findBoardCard(side, slot);
        onComplete?.();
        flights.push({
          side,
          slot,
          survivorLive: Boolean(survivor && survivor.active && survivor.visible),
          ghostDestroyed: target.active === false,
        });
      });

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(3);
    expect(placed.legal).toBe(true);

    // The fill-triggered resolution flies the unopposed auto-win slot too;
    // wait for that flight to be handed to the animator.
    const autoWinSlotIndex = BOARD_SLOT_COUNT - 1;
    const observed = await waitForCondition(
      () =>
        flights.some(
          (flight) =>
            flight.side === 'adversary' && flight.slot === autoWinSlotIndex,
        ),
      SCENE_WAIT_WALL_LIMIT_MS,
    );
    flightSpy.mockRestore();
    expect(observed).toBe(true);

    // The auto-win card stays on the board: only the disposable copy flew and
    // was destroyed on landing (AC1 for an unopposed slot).
    const autoWinFlight = flights.find(
      (flight) => flight.side === 'adversary' && flight.slot === autoWinSlotIndex,
    );
    expect(autoWinFlight?.survivorLive).toBe(true);
    expect(autoWinFlight?.ghostDestroyed).toBe(true);
  });

  /**
   * A board where the **player** filled its side first (5 player cards, slots
   * 0-4) while the adversary side is partial (henry-ii 3/1189 in slots 0-2),
   * phase `grace`: the adversary now takes one final placement. The pure
   * adversary policy's grace gate (sibling RISE-0MVCQU9JJ0078ANX) and the
   * controller both force a placement — the round must resolve instead of
   * drawing during grace.
   */
  function adversaryGraceBoard(): BoardSlot[] {
    const slots: BoardSlot[] = [];
    for (let slot = 0; slot < BOARD_SLOT_COUNT; slot += 1) {
      slots.push({
        // MIDDLE (d. 1198) fills slots 0-3 and john-de-courcy (d. 1219) holds
        // slot 4, so the shared timeline stays non-decreasing and the forced
        // grace play of william-de-burgh (d. 1206) into slot 3 is ordered-legal
        // left of john-de-courcy (RISE-0MVNZXRMZ001EZTC).
        player:
          slot < BOARD_SLOT_COUNT - 1
            ? [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }]
            : [{ spiritId: 'john-de-courcy', eraId: 'norman-lordship', year: 1150 }],
        adversary:
          slot < 3
            ? [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }]
            : [],
      });
    }
    return slots;
  }

  it('AC6 — the adversary grace turn is placement-only: the controller forces a placement that resolves the side-full board', async () => {
    const scene = await bootScene();
    // One weak hand card below the cap and a non-empty deck: the **pure**
    // win-aware policy would draw here (no winning placement exists and a
    // draw is legal), but grace is placement-only — the controller guard must
    // force the final placement so the round resolves instead of stalling.
    // The hand card is william-de-burgh (s3, d. 1206) so the forced placement
    // into slot 3/4 is ordered-legal right of the henry-ii row (d. 1189)
    // **and** contemporary with the ruaidri row it contests (their adult
    // windows overlap 1178–1186); the earlier strongbow (d. 1176) is rejected
    // by the ordered rule (RISE-0MVLJDVY600636W9 AC1).
    const state = sessionState({
      phase: 'grace',
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryHand: ['william-de-burgh'],
      adversaryDeck: ['robert-fitzstephen'],
      board: adversaryGraceBoard(),
    });
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();

    const result = scene.turnController.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    // Placement-only grace: the adversary placed (never drew), so the round
    // reached the fill-triggered resolution instead of settling a draw.
    expect(result.decision).toBe('place');
    expect(result.draw).toBeNull();
    expect(result.play.adversaryId).toBe('william-de-burgh');
    expect(scene.risingState.gameOver).toBe(false);
    expect(scene.turnController.lastFillResolution).not.toBeNull();
    // The board resolved away from grace (side-full trigger ended the round).
    expect(scene.risingState.phase).toBe('idle');

    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
  });

  it('AC4 — a grace turn with no legal placement discards and resolves the round', async () => {
    // The adversary's row already holds henry-ii (d. 1189) in slots 0-2 and its
    // only hand card is thomas-de-clare (d. 1287, adult window 1263-1287): its
    // two free slots (3 and 4) are both contested by the player, and the
    // 1287 card could have met neither ruaidri (window 1134-1198) nor
    // john-de-courcy (1168-1219) — so no placement is legal under the
    // contested-vs-empty split either (a contest is gated by coexistence
    // alone, RISE-0MVPAAGM3008OJAB). The grace turn's single final action is
    // the discard, which resolves the side-full round instead of stalling it
    // (RISE-0MVLFNI8I004PK1B AC4).
    const scene = await bootScene();
    const state = sessionState({
      phase: 'grace',
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryHand: ['thomas-de-clare'],
      adversaryDeck: ['robert-fitzstephen'],
      board: adversaryGraceBoard(),
    });
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();

    const result = scene.turnController.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    expect(result.decision).toBe('discard');
    expect(result.discard?.discarded).toBe('thomas-de-clare');
    expect(result.play.adversaryId).toBeNull();
    // The discard was the single final grace action: the round resolved.
    expect(scene.risingState.gameOver).toBe(false);
    expect(scene.turnController.lastFillResolution).not.toBeNull();
    expect(scene.risingState.phase).toBe('idle');
    // The card is in the adversary's face-up discard pile, not its draw deck.
    expect(scene.risingState.adversaryDiscard).toContain('thomas-de-clare');
    expect(scene.risingState.adversaryDeck).not.toContain('thomas-de-clare');

    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
  });

  it('AC6 — game-over still applies after the grace-turn fill-triggered resolution (deck exhaustion)', async () => {
    const scene = await bootScene();
    setGraceState(scene, { drawDeck: [], adversaryDeck: [] });

    scene.turnController.handleHandCardClick(0);
    const placed = scene.turnController.handleBoardSlotClick(3);
    expect(placed.legal).toBe(true);

    // Both decks exhausted (and the board resolved): the rules state settles
    // immediately to game-over, while the modal waits for the gated
    // presentation's final beat.
    expect(scene.risingState.phase).toBe('game-over');
    expect(scene.risingState.gameOver).toBe(true);
    expect(scene.gameOverOverlay).toBeNull();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);

    await waitForRoundSequence();
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);
    expect(scene.gameOverOverlay?.visible).toBe(true);
  });

  /**
   * RISE-0MVCFSM9B0019M8L AC3/AC4 — the dev-only "Reveal AI Cards" Debug
   * Tools entry flips the adversary hand face-up and back live, the custom
   * list keeps the four engine defaults, and the reveal state is never
   * persisted.
   */
  it('Debug Tools — Reveal AI Cards flips the hidden adversary hand end-to-end and is never persisted', async () => {
    const scene = await bootScene();
    const panel = (scene as unknown as {
      settingsPanel: {
        open: () => void;
        close: () => void;
        container: Phaser.GameObjects.Container;
      };
    }).settingsPanel;
    expect(panel).toBeTruthy();

    // Watch storage from here on: the reveal toggle must never persist state.
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    panel.open();
    const panelTexts = () => findPanelTextObjects(panel.container);

    // The custom dev list re-includes the four engine defaults plus the toggle
    // (supplying a list replaces the engine defaults).
    for (const label of [
      'Export Session',
      'State Inspector',
      'Game Events',
      'AI Decisions',
      'Reveal AI Cards',
    ]) {
      expect(panelTexts().some((text) => text.text === label), label).toBe(true);
    }

    const description = () =>
      panelTexts().find((text) => text.text.startsWith('AI cards:'))?.text;
    const waitForDescription = async (expected: string): Promise<void> => {
      // The live description poll runs on the Phaser clock, so poll up to the
      // shared wall-clock ceiling instead of a fixed headroom that can expire
      // on a CPU-starved host (RISE-0MVQ9A2BR007U21V).
      const deadline = Date.now() + SCENE_WAIT_WALL_LIMIT_MS;
      while (Date.now() < deadline) {
        if (description() === expected) return;
        await waitMs(100);
      }
      expect(description(), `description to become '${expected}'`).toBe(expected);
    };
    expect(description()).toBe('AI cards: hidden');
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(true);

    // Activate the entry through the real panel label handler.
    const title = panelTexts().find((text) => text.text === 'Reveal AI Cards')!;
    title.emit('pointerdown');

    // The flip is immediate (no restart, no scene reload).
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(false);
    const handCards = scene.boardRenderer.adversaryHandView.getCards() as unknown as {
      id: string;
    }[];
    const revealed = scene.boardRenderer.adversaryHandView.getSprites()[0] as
      | Phaser.GameObjects.Container
      | undefined;
    expect(revealed).toBeTruthy();
    expect(revealed!.getByName(`card-name-${handCards[0].id}`)).toBeTruthy();
    expect(revealed!.getByName(`adversary-card-back-${handCards[0].id}`)).toBeNull();
    await waitForDescription('AI cards: revealed');

    // A second activation hides the hand again, immediately and live.
    title.emit('pointerdown');
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(true);
    await waitForDescription('AI cards: hidden');

    // A fresh session (the Resume/rebuild path) returns to face-down even
    // after the hand was revealed.
    title.emit('pointerdown');
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(false);
    (scene as unknown as { startSession: (state: RisingState) => void }).startSession(
      scene.risingState,
    );
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(true);
    // The live description follows the session-scoped reset within the poll.
    await waitForDescription('AI cards: hidden');

    // No reveal state was ever written to browser storage.
    const revealWrites = setItemSpy.mock.calls.filter(([key]) =>
      /reveal|adversary/i.test(String(key)),
    );
    expect(revealWrites).toEqual([]);
    setItemSpy.mockRestore();
    panel.close();
  });

  /**
   * RISE-0MVPYDC9G004AXYP AC4 — the dev "Game Events" overlay renders the live
   * feed end-to-end: a scripted match emits a `draw` and the resolved board's
   * `face-off` entries, the overlay shows both, and it never falls back to its
   * "no events received yet" state.
   */
  it('Game Events — the dev overlay renders the live draw and face-off feed', async () => {
    const scene = await bootScene();

    // A player draw emits `draw` from the rules commit point.
    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // The grace-turn's single final play fills the player's row; the
    // resolution emits `face-off` per contested slot.
    setGraceState(scene, { drawDeck: [], adversaryDeck: [] });
    scene.turnController.handleHandCardClick(0);
    expect(scene.turnController.handleBoardSlotClick(3).legal).toBe(true);
    await waitForRoundSequence();

    const panel = (scene as unknown as {
      settingsPanel: {
        open: () => void;
        close: () => void;
        container: Phaser.GameObjects.Container;
      };
    }).settingsPanel;
    panel.open();
    const title = findPanelTextObjects(panel.container).find(
      (text) => text.text === 'Game Events',
    );
    expect(title).toBeTruthy();
    title!.emit('pointerdown');

    // The overlay renders its rows into a scroll container, so collect Text
    // objects through the display tree rather than only the scene's top level.
    const collectTexts = (
      objects: ReadonlyArray<Phaser.GameObjects.GameObject>,
    ): string[] => {
      const texts: string[] = [];
      for (const object of objects) {
        if (object instanceof Phaser.GameObjects.Text) texts.push(object.text);
        const nested = (object as unknown as { list?: Phaser.GameObjects.GameObject[] }).list;
        if (Array.isArray(nested)) texts.push(...collectTexts(nested));
      }
      return texts;
    };
    const overlayTexts = (): string[] => collectTexts(scene.children.list);

    expect(
      await waitForCondition(
        () => overlayTexts().some((text) => text.includes('[draw]')),
        SCENE_WAIT_WALL_LIMIT_MS,
      ),
      'the overlay renders the live draw entry',
    ).toBe(true);

    const rendered = overlayTexts();
    expect(rendered.some((text) => text.includes('[face-off]'))).toBe(true);
    expect(
      rendered.some((text) => text.includes('no events received yet')),
    ).toBe(false);
    panel.close();
  });
});

// ── Animated draw: face-down flight then in-place reveal (RISE-0MVCFRD8I007Z1W3) ──

/**
 * The drawn-card animation (RISE-0MVCFRD8I007Z1W3): the player's drawn spirit
 * flies face-down from the draw deck to its hand slot and flips face-up in
 * place; the adversary's drawn card flies face-down with no flip. These tests
 * assert the observable presentation through the live renderer — the overlay
 * on the in-flight card and its removal after the flip — never the shape of
 * the implementation.
 */
describe('TheRisingScene animated draw (RISE-0MVCFRD8I007Z1W3)', () => {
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
    localStorage.removeItem('tce-ui-reduced-motion');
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
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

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

  /** The rendered player hand sprite for a spirit, if present. */
  function handSpriteOf(
    scene: TheRisingScene,
    spiritId: string,
  ): (Phaser.GameObjects.GameObject & { getByName?(name: string): Phaser.GameObjects.GameObject | null }) | undefined {
    return scene.boardRenderer.findSpiritSprite('hand', spiritId) as never;
  }

  it('AC1 — the player draw flies the card face-down and flips it face-up in place after landing', async () => {
    const scene = await bootScene();
    // A distinct drawn card (no duplicate ids in the hand) so the lookup
    // unambiguously targets the card that was just drawn.
    setState(scene, sessionState({ startingHand: [MIDDLE], drawDeck: [EARLIEST, LATEST] }));
    const layout = scene.boardRenderer.getLayout();

    // Click the draw deck: the front card (EARLIEST) is drawn and animated.
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // While the flight is still running the card is face-down: the player's
    // green deck back overlay sits on the hand sprite (RISE-0MVLFH6R6005P4AP
    // AC2 — the hand back is the side's deck back, not the shared `card_back`).
    const midFlight = handSpriteOf(scene, EARLIEST);
    expect(midFlight).toBeTruthy();
    const overlayDuringFlight = midFlight!.getByName?.(`card-back-overlay-${EARLIEST}`) as
      | Phaser.GameObjects.Image
      | undefined;
    expect(overlayDuringFlight).toBeTruthy();
    expect(overlayDuringFlight!.texture.key).toBe(RISING_PLAYER_BACK_KEY);
    expect(overlayDuringFlight!.texture.key).not.toBe('card_back');

    // After the deal + flip total elapses the overlay is gone — the card has
    // flipped face-up in place (the sprite is still the drawn hand card).
    const deadline = Date.now() + RISING_DEAL_FLIP_MS + 8000;
    let finalSprite = handSpriteOf(scene, EARLIEST);
    while (Date.now() < deadline) {
      finalSprite = handSpriteOf(scene, EARLIEST);
      if (
        finalSprite &&
        !finalSprite.getByName?.(`card-back-overlay-${EARLIEST}`)
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(finalSprite).toBeTruthy();
    expect(finalSprite!.getByName?.(`card-back-overlay-${EARLIEST}`)).toBeFalsy();
  });

  it('AC3 — the adversary draw flies its drawn card with no flip', async () => {
    const scene = await bootScene();
    // An adversary draw decision: empty hand, seeded deck, no winning play.
    const state = sessionState({
      adversaryHand: [],
      adversaryDeck: ['henry-ii'],
    });
    setState(scene, state);
    const layout = scene.boardRenderer.getLayout();
    const dealSpy = vi.spyOn(scene.animator, 'dealAdversaryCard');

    const result = scene.turnController.startAdversaryTurn();
    expect(result.result.legal).toBe(true);
    expect(result.decision).toBe('draw');
    expect(result.draw?.drawn).toBe('henry-ii');

    // The drawn adversary card is animated from the adversary deck centre to
    // its hand slot; no flip is requested for the adversary's card.
    expect(dealSpy).toHaveBeenCalledTimes(1);
    const options = dealSpy.mock.calls[0][0];
    expect(options.source.x).toBe(layout.adversaryDeck.center.x);
    expect(options.source.y).toBe(layout.adversaryDeck.center.y);
    expect(options.reveal).not.toBe(true);

    // After the flight, the card rests in the adversary hand and the hand
    // still renders through the renderer's face-down default (no forced
    // faces, no overlay toggling).
    const deadline = Date.now() + RISING_ANIM_DURATION + 5000;
    while (Date.now() < deadline) {
      const sprites = scene.boardRenderer.adversaryHandView.getSprites();
      const drawn = sprites.find((sprite) => sprite.name === 'adversary-henry-ii');
      if (drawn) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const sprites = scene.boardRenderer.adversaryHandView.getSprites();
    const drawn = sprites.find((sprite) => sprite.name === 'adversary-henry-ii');
    expect(drawn).toBeTruthy();
    const container = drawn as unknown as Phaser.GameObjects.Container;
    expect(container.getByName('card-back-overlay-henry-ii')).toBeNull();
    expect(scene.boardRenderer.adversaryFacesHidden).toBe(true);
  });

  it('AC5 — reduced motion settles both draws instantly: face-up player card, no flight overlay, draw still animates through the animator', async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, sessionState({ startingHand: [MIDDLE], drawDeck: [EARLIEST, LATEST] }));
    const layout = scene.boardRenderer.getLayout();
    const animator = scene.turnController.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);

    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // The draw settled instantly: the drawn card is face-up at its resting
    // hand position (no face-down overlay, no in-flight state) the moment the
    // handler settles.
    const sprite = handSpriteOf(scene, EARLIEST);
    expect(sprite).toBeTruthy();
    expect(sprite!.getByName?.(`card-back-overlay-${EARLIEST}`)).toBeFalsy();
  });
});

/** Sleep helper (browser-suite local; `sleep` is scoped to an earlier describe). */
function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Recursively collect every text object inside a Settings panel container. */
function findPanelTextObjects(
  container: Phaser.GameObjects.Container,
): Phaser.GameObjects.Text[] {
  const out: Phaser.GameObjects.Text[] = [];
  const visit = (node: Phaser.GameObjects.Container): void => {
    for (const child of node.list) {
      if (child instanceof Phaser.GameObjects.Text) out.push(child);
      else if (child instanceof Phaser.GameObjects.Container) visit(child);
    }
  };
  visit(container);
  return out;
}

// ── Ordered placement: highlights and rejection feedback ─────────────
// (RISE-0MVLJDUTM006NQIL, AC4). The highlight/drop path derives legality
// from the rules layer, so an out-of-order slot is omitted from the valid
// drops and a click/drop on it is rejected with the readable rules reason.

describe('TheRisingScene ordered-placement highlights (AC4, RISE-0MVLJDUTM006NQIL)', () => {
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
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** Simulate a full drag gesture from (sx,sy) to (dx,dy) at scene coordinates. */
  async function simulateDrag(
    scene: TheRisingScene,
    sx: number,
    sy: number,
    dx: number,
    dy: number,
  ): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const at = (type: string, x: number, y: number) =>
      canvas.dispatchEvent(new MouseEvent(type, {
        clientX: rect.left + (x / scene.scale.width) * rect.width,
        clientY: rect.top + (y / scene.scale.height) * rect.height,
        bubbles: true, cancelable: true, view: window, button: 0,
      }));
    at('mousedown', sx, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    at('mousemove', sx + 6, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    at('mousemove', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 80));
    at('mouseup', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  /**
   * A board where the player has hugh-de-lacy (d. 1243) at slot 1 and the hand
   * holds aoife-mac-murrough (d. 1188): only slot 0 keeps the row
   * non-decreasing; slots 2–4 are out of order. The slot-1 figure is also too
   * late to share an adult year with Aoife, so an own-occupied slot is not a
   * legal stacking target here either (RISE-0MVSRUDCV0061WH0).
   */
  function orderedHighlightState(): RisingState {
    const base = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 1
        ? { ...slot, player: [{ spiritId: 'hugh-de-lacy', eraId: 'norman-lordship', year: 1176 }] }
        : slot,
    );
    return { ...base, board };
  }

  it('AC4 — an out-of-order slot is omitted from the valid-drop highlights and a click/drop on it is rejected; an in-order slot still highlights', async () => {
    const scene = await bootScene();
    setState(scene, orderedHighlightState());

    // The legality-derived valid-drop set excludes the out-of-order slots and
    // keeps the in-order leftmost slot.
    const valid = scene.turnController.getValidDropSlots({
      kind: 'hand',
      handIndex: 0,
      spiritId: LATEST,
    });
    expect([...valid].sort()).toEqual([0]);

    // A real drag towards an out-of-order slot rejects the drop: the card
    // stays in hand and the board is untouched.
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[3];
    expect(source).toBeTruthy();
    await simulateDrag(scene, source!.x, source!.y, target.x, target.y);
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);

    // A click on the out-of-order slot is rejected with the readable rules
    // reason naming the constraining neighbour slot and year.
    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const rejected = scene.turnController.handleBoardSlotClick(3);
    expect(rejected.legal).toBe(false);
    const rejectedReason = rejected.legal ? '' : rejected.reason;
    expect(rejectedReason).toContain('slot 1');
    expect(rejectedReason).toContain('1243');
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);

    // The in-order slot still accepts the click placement.
    const accepted = scene.turnController.handleBoardSlotClick(0);
    expect(accepted.legal).toBe(true);
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(LATEST);
    expect(scene.risingState.hand).not.toContain(LATEST);
  });

  /**
   * A board where the **adversary's** henry-ii (d. 1189) at slot 2 is the only
   * blocker: the player row is empty, so per-side ordering would accept every
   * free slot, but the shared timeline forbids aoife-mac-murrough (d. 1188) to
   * its right (1188 < 1189). The slots left of the constraining card stay
   * legal, and the card's own slot stays contestable.
   */
  function crossSideBlockedState(): RisingState {
    const base = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['strongbow', 'strongbow', 'strongbow', 'strongbow', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 2
        ? { ...slot, adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] }
        : slot,
    );
    return { ...base, board };
  }

  it('AC4 — a slot blocked only by the other side\u2019s card is omitted from the highlights and its click/drop is rejected with copy naming the constraining card', async () => {
    const scene = await bootScene();
    setState(scene, crossSideBlockedState());

    // Aoife (d. 1188) may sit left of Henry II (d. 1189) — slots 0–1 — or
    // contest the card in its own slot 2, but never right of it (slots 3–4:
    // 1189 ≤ 1188 fails). The two blocked slots are illegal **only** because of
    // the adversary's card, so the rule-derived highlight set omits them.
    const valid = scene.turnController.getValidDropSlots({
      kind: 'hand',
      handIndex: 0,
      spiritId: LATEST,
    });
    expect([...valid].sort()).toEqual([0, 1, 2]);

    // A real drag towards the cross-side-blocked slot rejects the drop: the
    // card stays in hand and the board is untouched.
    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[3];
    expect(source).toBeTruthy();
    await simulateDrag(scene, source!.x, source!.y, target.x, target.y);
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);

    // A click on it is rejected with the readable rules reason naming the
    // constraining card — the adversary's card at slot 2, death year 1189
    // (the same slot/year convention the RISE-0MVLJDUTM006NQIL copy uses).
    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const rejected = scene.turnController.handleBoardSlotClick(3);
    expect(rejected.legal).toBe(false);
    const rejectedReason = rejected.legal ? '' : rejected.reason;
    expect(rejectedReason).toContain('slot 2');
    expect(rejectedReason).toContain('1189');
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);

    // A slot legal across both sides (slot 0, left of the adversary's card)
    // still highlights and accepts the click placement.
    const accepted = scene.turnController.handleBoardSlotClick(0);
    expect(accepted.legal).toBe(true);
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(LATEST);
    expect(scene.risingState.hand).not.toContain(LATEST);
  });
});

// ── Discard interaction (RISE-0MVLJDY46000S9I7, AC2/AC3/AC6) ──
//
// The discard escape reaches the screen: a face-up discard pile per side, a hit
// zone positioned from the layout document, click-selected and drag-drop
// discards, an illegal discard rejected with the rules reason, a reversible
// command, and a transcript entry.

describe('TheRisingScene discard interaction (AC2/AC3/AC6)', () => {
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
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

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
    await new Promise((resolve) => setTimeout(resolve, 60));
  }

  async function simulateDrag(
    scene: TheRisingScene,
    sx: number,
    sy: number,
    dx: number,
    dy: number,
  ): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const at = (type: string, x: number, y: number) =>
      canvas.dispatchEvent(new MouseEvent(type, {
        clientX: rect.left + (x / scene.scale.width) * rect.width,
        clientY: rect.top + (y / scene.scale.height) * rect.height,
        bubbles: true, cancelable: true, view: window, button: 0,
      }));
    at('mousedown', sx, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    at('mousemove', sx + 6, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    at('mousemove', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 80));
    at('mouseup', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  /** A deterministic session: one hand card, a card in the draw deck. */
  function discardableState(overrides: Partial<RisingState> = {}): RisingState {
    return sessionState({
      hand: [EARLIEST, MIDDLE],
      drawDeck: [LATEST],
      adversaryHand: ['strongbow'],
      adversaryDeck: ['robert-fitzstephen'],
      ...overrides,
    });
  }

  it('AC2 — renders a face-up discard pile per side, positioned from the layout document', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
      adversaryDiscardPile: { getSprite(): Phaser.GameObjects.Image };
    };
    expect(renderer.playerDiscardPile).toBeTruthy();
    expect(renderer.adversaryDiscardPile).toBeTruthy();

    // The player's discard hit zone is built from the layout document too.
    const discardZones = scene.children.list.filter((child) => child.name === 'discard-zone');
    expect(discardZones).toHaveLength(1);
    expect((discardZones[0] as Phaser.GameObjects.Zone).x).toBeCloseTo(
      scene.boardRenderer.getLayout().discard.center.x,
      5,
    );

    // Both piles sit at the layout document's discard anchors — no hard-coded
    // pixel positions.
    const layout = scene.boardRenderer.getLayout();
    expect(renderer.playerDiscardPile.getSprite().x).toBeCloseTo(layout.discard.center.x, 5);
    expect(renderer.playerDiscardPile.getSprite().y).toBeCloseTo(layout.discard.center.y, 5);
    expect(renderer.adversaryDiscardPile.getSprite().x).toBeCloseTo(
      layout.adversaryDiscard.center.x,
      5,
    );
  });

  it('AC2/AC6 — select → discard zone → pile shows the card → undo restores it → transcript entry', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());
    const layout = scene.boardRenderer.getLayout();
    const renderer = scene.boardRenderer as unknown as {
      playerDiscardPile: { getSprite(): Phaser.GameObjects.Image; getCountText(): { text: string } };
    };
    const transcriptEvents = () =>
      scene.transcriptRecorder.getTranscript().events as ReadonlyArray<{
        type: string;
        cardId?: string;
        side?: string;
      }>;

    // Select the hand card, then click the discard zone (a real pointer click
    // at the layout-resolved position).
    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    // Allow a couple of frames so the freshly rebuilt discard hit zone is in
    // Phaser's interactive list before the synthetic DOM click is processed.
    await new Promise((resolve) => setTimeout(resolve, 120));
    await dispatchClick(scene, layout.discard.center.x, layout.discard.center.y);

    // The card left the hand and landed on the player's face-up discard pile.
    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(scene.risingState.playerDiscard).toContain(EARLIEST);

    // AC2 — the pile paints the discarded card face-up (its portrait texture,
    // not the green card back) and repainted its count.
    const sprite = renderer.playerDiscardPile.getSprite();
    expect(sprite.texture.key).toContain(EARLIEST);
    expect(sprite.texture.key).not.toBe('rising-card-back-player');
    expect(renderer.playerDiscardPile.getCountText().text).toBe('1');

    // AC6 — the discard is in the transcript.
    expect(transcriptEvents()).toContainEqual(
      expect.objectContaining({ type: 'discard', side: 'player', cardId: EARLIEST }),
    );

    // AC4 — one undo restores the hand, the pile and the phase.
    const adversaryRoundSettled = Date.now() + 5000;
    while (scene.turnController.isResolutionSequencePlaying && Date.now() < adversaryRoundSettled) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(scene.turnController.undo()).toBe(true);
    expect(scene.risingState.hand).toContain(EARLIEST);
    expect(scene.risingState.playerDiscard).not.toContain(EARLIEST);
    // The pile repainted empty.
    expect(renderer.playerDiscardPile.getCountText().text).toBe('0');
  });

  it('AC3 — dragging a hand card onto the discard zone discards it', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());
    const layout = scene.boardRenderer.getLayout();
    const source = scene.boardRenderer.handView.getBasePosition(0);
    expect(source).toBeTruthy();

    await simulateDrag(
      scene,
      source!.x,
      source!.y,
      layout.discard.center.x,
      layout.discard.center.y,
    );

    expect(scene.risingState.hand).not.toContain(EARLIEST);
    expect(scene.risingState.playerDiscard).toContain(EARLIEST);
  });

  it('AC3 — an illegal discard is rejected with the rules reason and no state change', async () => {
    const scene = await bootScene();
    // The `draw` phase forbids discarding (the state machine's rule).
    const state = discardableState({ phase: 'draw' });
    setState(scene, state);
    const before = scene.risingState;

    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);
    const rejected = scene.turnController.handleDiscardZoneClick();
    expect(rejected.legal).toBe(false);
    expect(rejected.legal ? '' : rejected.reason).toMatch(/Cannot discard while in phase "draw"/);

    // No state change: the hand and the pile are untouched.
    expect(scene.risingState.hand).toEqual(before.hand);
    expect(scene.risingState.playerDiscard).toEqual(before.playerDiscard);
  });

  it('AC3 — a discard click with no selection is rejected and leaves the state untouched', async () => {
    const scene = await bootScene();
    setState(scene, discardableState());

    const rejected = scene.turnController.handleDiscardZoneClick();
    expect(rejected.legal).toBe(false);
    expect(scene.risingState.playerDiscard).toEqual([]);
    expect(scene.risingState.hand).toContain(EARLIEST);
  });

  it('AC2 — the adversary discard pile paints the adversary discards face-up', async () => {
    const scene = await bootScene();
    setState(scene, discardableState({ adversaryDiscard: ['strongbow'] }));
    const renderer = scene.boardRenderer as unknown as {
      adversaryDiscardPile: {
        getSprite(): Phaser.GameObjects.Image;
        getCountText(): { text: string };
      };
    };
    const sprite = renderer.adversaryDiscardPile.getSprite();
    expect(sprite.texture.key).toContain('strongbow');
    expect(sprite.texture.key).not.toBe('rising-card-back-adversary');
    expect(renderer.adversaryDiscardPile.getCountText().text).toBe('1');
  });
});

// ── Conveyor shift and both-card VP feedback (progressiveFaceOff) ─────
//
// RISE-0MVM8CMMN004MDYR (parent AC8): browser-level proof of the shipped
// conveyor mechanic in the **real** scene. The suite above is the
// `latestDeath` regression gate and pins every scene-driven test to the legacy
// cadence, so this block re-selects the default mechanic and drives a slot-0
// face-off through the public interaction handlers: the cards slide one slot
// left, slot 4 empties, the both-card award is presented distinctly from an
// ordinary face-off, a multi-step cascade plays beat by beat, and the
// transcript records one event per cascade step. The last test asserts the same
// play is inert under `latestDeath`, so this spec coexists with the legacy
// mechanic's suite.

/** Every transcript event type the conveyor mechanic adds. */
const PROGRESSIVE_EVENT_TYPES = [
  'immediate-face-off',
  'both-card-vp',
  'timeline-shift',
] as const;

/** Accessors the renderer exposes for the conveyor overlay (presentation API). */
interface ProgressiveRendererProbe {
  findBoardCard(
    side: 'player' | 'adversary',
    slotIndex: number,
  ): (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Transform) | undefined;
  boardSlots(): readonly { x: number; y: number }[];
  getBothCardVpIndications(): ReadonlyMap<
    number,
    { container: Phaser.GameObjects.Container; label: Phaser.GameObjects.Text; vpBadge: Phaser.GameObjects.Text }
  >;
  getTimelineShiftIndication(): {
    container: Phaser.GameObjects.Container;
    label: Phaser.GameObjects.Text;
  } | null;
  getFaceOffIndications(): ReadonlyMap<
    number,
    { container: Phaser.GameObjects.Container; vpBadge?: Phaser.GameObjects.Text }
  >;
  showBothCardVpIndication(slotIndex: number, side: 'player' | 'adversary', ownStrengthVp: number): unknown;
  showTimelineShiftIndication(): unknown;
}

describe('TheRisingScene conveyor shift and both-card VP feedback (progressiveFaceOff)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    // The shipped default, selected explicitly: the file-level `beforeEach`
    // pins the legacy cadence for the interaction suite, and this nested hook
    // runs after it.
    setProgressionMechanicOverride('progressiveFaceOff');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    if (game) game.destroy(true, false);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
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
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  const rendererOf = (scene: TheRisingScene): ProgressiveRendererProbe =>
    scene.boardRenderer as unknown as ProgressiveRendererProbe;

  /** The transcript event types this mechanic adds, in recording order. */
  function progressiveEventTypes(scene: TheRisingScene): string[] {
    return scene.transcriptRecorder
      .getTranscript()
      .events.map((event) => event.type)
      .filter((type) => (PROGRESSIVE_EVENT_TYPES as readonly string[]).includes(type));
  }

  /**
   * A board one slot-0 play away from a conveyor shift.
   *
   * Slot 0 holds only the adversary (strongbow, strength 2); slot 1 is empty,
   * so the shift leaves slot 0 uncontested and the cascade stops after one
   * step. Slot 2 holds a player card (cathal-crobhdearg, d. 1224) and slot 4 an
   * adversary card (king-john, d. 1216), so the shift is visible — both move one
   * slot left and slot 4 empties. The hand card ruaidri-ua-conchobair (strength
   * 3, d. 1198) is ordered-legal at slot 0: it stays left of cathal (d. 1224)
   * **and** king-john (d. 1216) on the shared timeline, and it is contemporary
   * with strongbow (their adult windows overlap), so the slot is contestable
   * and the player wins it 3–2.
   *
   * The adversary hand is empty and its deck seeded, so the auto round that
   * follows the presentation draws and leaves the board untouched.
   */
  function shiftBoard(): BoardSlot[] {
    const empty: BoardSlot = { player: [], adversary: [] };
    return [
      { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
      empty,
      {
        player: [{ spiritId: 'cathal-crobhdearg', eraId: 'norman-lordship', year: 1153 }],
        adversary: [],
      },
      empty,
      { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
    ];
  }

  function shiftState(): RisingState {
    return sessionState({
      hand: [MIDDLE],
      drawDeck: [EARLIEST],
      adversaryHand: [],
      adversaryDeck: ['robert-fitzstephen'],
      board: shiftBoard(),
    });
  }

  it('AC1/AC2/AC4 — a slot-0 face-off slides the timeline one slot left, empties slot 4 and presents the both-card award', async () => {
    const scene = await bootScene();
    const renderer = rendererOf(scene);
    const before = setState(scene, shiftState());

    // Before the play: slot 0 is adversary-only, a player card sits in slot 2
    // and an adversary card in slot 4 — the cards that must visibly move.
    expect(renderer.findBoardCard('adversary', 0)).toBeTruthy();
    expect(renderer.findBoardCard('player', 2)).toBeTruthy();
    expect(renderer.findBoardCard('adversary', 4)).toBeTruthy();
    const slotCentres = renderer.boardSlots();

    // Record the slide the animator is asked to play (then let it play), so
    // the travel can be observed rather than inferred from the settled state.
    const playShift = scene.animator.shiftTimelineCards.bind(scene.animator);
    const moves: Array<{
      target: unknown;
      from: { x: number; y: number };
      to: { x: number; y: number };
    }> = [];
    vi.spyOn(scene.animator, 'shiftTimelineCards').mockImplementation((incoming, onComplete) => {
      for (const move of incoming) {
        moves.push({ target: move.target, from: { ...move.from }, to: { ...move.to } });
      }
      playShift(incoming, onComplete);
    });
    const bothCardSpy = vi.spyOn(renderer as unknown as TheRisingRenderer, 'showBothCardVpIndication');

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(true);

    // AC1 — the rules settled on the placement: both slot-0 cards left the
    // board, every remaining card moved one slot left, slot 4 is empty and the
    // winner scored the loser's strength **and** its own card.
    const resolution = scene.turnController.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(1);
    const [step] = resolution!.steps;
    expect(step).toMatchObject({
      slotIndex: 0,
      bothCardVp: true,
      shifted: true,
      loser: 'adversary',
      loserCardId: 'strongbow',
      ownStrengthVp: 3,
    });
    expect(step.playerVp).toBe(5); // strongbow's strength 2 + ruaidri's own 3
    expect(scene.risingState.board[0]).toEqual({ player: [], adversary: [] });
    expect(topOfStack(scene.risingState.board, 1, 'player')?.spiritId).toBe('cathal-crobhdearg');
    expect(topOfStack(scene.risingState.board, 3, 'adversary')?.adversaryId).toBe('king-john');
    expect(scene.risingState.board[4]).toEqual({ player: [], adversary: [] });
    expect(scene.risingState.playerVp - before.playerVp).toBe(step.playerVp);
    // The clock is bypassed under this mechanic, never advanced.
    expect(scene.risingState.clock).toBe(before.clock);

    // AC1 — the repainted board shows the shift: the two survivors are drawn at
    // their new slots and slot 4 holds nothing.
    expect(renderer.findBoardCard('player', 2)).toBeUndefined();
    expect(renderer.findBoardCard('adversary', 4)).toBeUndefined();
    const shiftedPlayer = renderer.findBoardCard('player', 1);
    const shiftedAdversary = renderer.findBoardCard('adversary', 3);
    expect(shiftedPlayer).toBeTruthy();
    expect(shiftedAdversary).toBeTruthy();

    // …and the movement is animated one slot left: each surviving card travels
    // from its old slot centre to the next one left (a jump-cut would leave no
    // travel to observe).
    expect(moves).toHaveLength(2);
    const playerMove = moves.find((move) => move.target === shiftedPlayer);
    const adversaryMove = moves.find((move) => move.target === shiftedAdversary);
    expect(playerMove).toBeTruthy();
    expect(adversaryMove).toBeTruthy();
    expect(playerMove!.from.x).toBeCloseTo(slotCentres[2].x, 5);
    expect(playerMove!.to.x).toBeCloseTo(slotCentres[1].x, 5);
    expect(adversaryMove!.from.x).toBeCloseTo(slotCentres[4].x, 5);
    expect(adversaryMove!.to.x).toBeCloseTo(slotCentres[3].x, 5);
    // The shift is named on screen while it plays.
    expect(renderer.getTimelineShiftIndication()?.label.text).toBe(RISING_TIMELINE_SHIFT_LABEL);

    // The cards actually travel: the player card lands on its new slot centre.
    expect(await waitUntil(() => Math.abs(shiftedPlayer!.x - slotCentres[1].x) < 1)).toBe(true);
    expect(await waitUntil(() => Math.abs(shiftedAdversary!.x - slotCentres[3].x) < 1)).toBe(true);

    // AC2 — the both-card award lands on its gated beat, captioned distinctly
    // from the ordinary face-off panel painted in the same slot: the face-off
    // panel presents the step's whole award (+5 — the loser's 2 plus the
    // winner's own 3), while the named BOTH CARDS panel isolates the
    // winner's **own-card** share (+3) that makes slot 0 different.
    expect(await waitUntil(() => renderer.getBothCardVpIndications().size > 0)).toBe(true);
    const bothCard = renderer.getBothCardVpIndications().get(0);
    expect(bothCard?.label.text).toBe(RISING_BOTH_CARD_VP_LABEL);
    expect(bothCard?.vpBadge.text).toBe('+3 VP');
    const faceOff = renderer.getFaceOffIndications().get(0) as
      | { label?: Phaser.GameObjects.Text; vpBadge?: Phaser.GameObjects.Text }
      | undefined;
    expect(faceOff).toBeTruthy();
    expect(faceOff?.vpBadge?.text).toBe('+5 VP');
    expect(bothCardSpy).toHaveBeenCalledTimes(1);

    // AC4 — the transcript records one event per step: the immediate face-off,
    // the slot-0 both-card award (its own `both-card-vp` detail plus the
    // single-source `vp-awarded`) and the timeline shift.
    const events = scene.transcriptRecorder.getTranscript().events;
    const progressive = events.filter(
      (event) =>
        event.type === 'vp-awarded'
        || (PROGRESSIVE_EVENT_TYPES as readonly string[]).includes(event.type),
    );
    expect(progressive.map((event) => event.type)).toEqual([
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
    ]);
    expect(progressive[0]).toMatchObject({ type: 'immediate-face-off', cascadeStep: 0, slotIndex: 0 });
    expect(progressive[1]).toMatchObject({
      type: 'vp-awarded',
      side: 'player',
      amount: 5,
      source: 'slot-0-both-card',
    });
    expect(progressive[2]).toMatchObject({
      type: 'both-card-vp',
      slotIndex: 0,
      side: 'player',
      winnerCardId: MIDDLE,
      loserCardId: 'strongbow',
      ownStrengthVp: 3,
      cascadeStep: 0,
    });
    expect(progressive[3]).toMatchObject({
      type: 'timeline-shift',
      cascadeStep: 0,
      clearedCardIds: [MIDDLE, 'strongbow'],
      vacatedSlot: BOARD_SLOT_COUNT - 1,
      cascaded: false,
    });

    // The gated presentation settles: the gate releases and every resolution
    // overlay is cleared (no lingering sprites).
    expect(await waitUntil(() => !scene.turnController.isResolutionSequencePlaying)).toBe(true);
    expect(renderer.getBothCardVpIndications().size).toBe(0);
    expect(renderer.getTimelineShiftIndication()).toBeNull();
  });

  /**
   * A board whose slot 0 is adversary-only (henry-ii, 3/1189) and whose slot 1
   * is contested (ruaidri-ua-conchobair vs william-de-burgh), so the first
   * conveyor shift moves that pair into slot 0 and re-contests it: the single
   * placement resolves a **two-step** cascade.
   */
  function cascadeBoard(): BoardSlot[] {
    const empty: BoardSlot = { player: [], adversary: [] };
    return [
      { player: [], adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] },
      {
        player: [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }],
        adversary: [{ adversaryId: 'william-de-burgh', eraId: 'norman-lordship' }],
      },
      empty,
      empty,
      empty,
    ];
  }

  it('AC3/AC4 — a two-step cascade plays one fight beat per step and records one event set per step', async () => {
    const scene = await bootScene();
    setState(
      scene,
      sessionState({
        hand: [EARLIEST],
        drawDeck: ['art-macmurrough-kavanagh'],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board: cascadeBoard(),
      }),
    );

    // Timestamp every cascade beat and note whether the input gate was still
    // closed when it landed — the observable "played step by step, not as a
    // single jump-cut".
    const playStep = scene.animator.playCascadeStep.bind(scene.animator);
    const steps: Array<{ at: number; gated: boolean }> = [];
    vi.spyOn(scene.animator, 'playCascadeStep').mockImplementation((options) => {
      steps.push({ at: performance.now(), gated: scene.turnController.isResolutionSequencePlaying });
      playStep(options);
    });
    const faceOffSpy = vi.spyOn(scene.boardRenderer, 'showFaceOffIndication');
    const bothCardSpy = vi.spyOn(scene.boardRenderer, 'showBothCardVpIndication');
    const shiftSpy = vi.spyOn(scene.boardRenderer, 'showTimelineShiftIndication');

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(true);

    // The rules settled both steps immediately — the placement frame itself
    // presents no beat yet, which is what makes the cascade readable instead of
    // a jump-cut.
    expect(scene.turnController.lastImmediateResolution?.steps).toHaveLength(2);
    expect(steps).toHaveLength(0);
    expect(scene.turnController.isResolutionSequencePlaying).toBe(true);

    // AC4 — one event set per cascade step, in resolution order.
    const events = scene.transcriptRecorder.getTranscript().events;
    const progressive = events.filter(
      (event) =>
        event.type === 'vp-awarded'
        || (PROGRESSIVE_EVENT_TYPES as readonly string[]).includes(event.type),
    );
    expect(progressive.map((event) => event.type)).toEqual([
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'vp-awarded',
      'both-card-vp',
      'timeline-shift',
    ]);
    expect(progressiveEventTypes(scene)).toEqual([
      'immediate-face-off',
      'both-card-vp',
      'timeline-shift',
      'immediate-face-off',
      'both-card-vp',
      'timeline-shift',
    ]);
    // Every step names its own cascade index and the shift records that it
    // cascaded.
    expect(events.filter((event) => event.type === 'immediate-face-off').map(
      (event) => (event as { cascadeStep: number }).cascadeStep,
    )).toEqual([0, 1]);
    expect(events.filter((event) => event.type === 'timeline-shift').map(
      (event) => (event as { cascaded: boolean }).cascaded,
    )).toEqual([true, false]);

    // AC3 — one fight beat per cascade step, paced by the per-slot interval
    // rather than fired on the commit frame.
    expect(await waitUntil(() => steps.length === 2)).toBe(true);
    expect(steps.every((step) => step.gated)).toBe(true);
    expect(steps[1].at - steps[0].at).toBeGreaterThanOrEqual(RISING_CASCADE_STEP_INTERVAL - 50);
    // Each step painted its own face-off panel and its own both-card award (the
    // slot-0 panel is replaced per step, so the call count is the per-step
    // evidence), and the shift banner is raised once per cascade.
    expect(faceOffSpy).toHaveBeenCalledTimes(2);
    expect(bothCardSpy).toHaveBeenCalledTimes(2);
    expect(shiftSpy).toHaveBeenCalledTimes(1);

    // Both contesting pairs cleared and the timeline slid twice: the board is
    // empty and slot 4 is still empty.
    expect(
      scene.risingState.board.every(
        (slot) => slot.player.length === 0 && slot.adversary.length === 0,
      ),
    ).toBe(true);
    expect(scene.risingState.board[BOARD_SLOT_COUNT - 1]).toEqual({ player: [], adversary: [] });

    expect(await waitUntil(() => !scene.turnController.isResolutionSequencePlaying)).toBe(true);
    expect(rendererOf(scene).getBothCardVpIndications().size).toBe(0);
    expect(rendererOf(scene).getTimelineShiftIndication()).toBeNull();
  });

  it('AC2 — a non-slot-0 immediate face-off scores the loser only and never shifts the timeline', async () => {
    const scene = await bootScene();
    const renderer = rendererOf(scene);
    const before = setState(
      scene,
      sessionState({
        hand: [MIDDLE],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board: [
          { player: [], adversary: [] },
          { player: [], adversary: [] },
          { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
          { player: [], adversary: [] },
          { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
        ],
      }),
    );
    const shiftSpy = vi.spyOn(scene.boardRenderer, 'showTimelineShiftIndication');

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);

    // The contest resolved immediately, the winner survived and only the
    // loser's strength scored — the slot-0 both-card rule does not apply off
    // slot 0.
    const resolution = scene.turnController.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(1);
    expect(resolution!.steps[0]).toMatchObject({
      slotIndex: 2,
      bothCardVp: false,
      shifted: false,
      ownStrengthVp: 0,
      winner: 'player',
      loser: 'adversary',
    });
    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe(MIDDLE);
    expect(scene.risingState.board[2]?.adversary).toEqual([]);
    expect(scene.risingState.playerVp - before.playerVp).toBe(2);
    // Nothing moved: the card in slot 4 is still in slot 4 (no conveyor shift).
    expect(topOfStack(scene.risingState.board, 4, 'adversary')?.adversaryId).toBe('king-john');
    expect(renderer.findBoardCard('adversary', 4)).toBeTruthy();

    // The transcript keeps the plain immediate-face-off source and adds no
    // both-card or shift events.
    const events = scene.transcriptRecorder.getTranscript().events;
    const immediate = events.filter(
      (event) =>
        event.type === 'vp-awarded'
        || (PROGRESSIVE_EVENT_TYPES as readonly string[]).includes(event.type),
    );
    expect(immediate.map((event) => event.type)).toEqual(['immediate-face-off', 'vp-awarded']);
    expect(immediate[1]).toMatchObject({ type: 'vp-awarded', source: 'immediate-face-off', amount: 2 });

    // …and on screen: a plain face-off panel, no both-card award, no shift
    // banner.
    expect(await waitUntil(() => renderer.getFaceOffIndications().size > 0)).toBe(true);
    expect(renderer.getBothCardVpIndications().size).toBe(0);
    expect(renderer.getTimelineShiftIndication()).toBeNull();
    expect(shiftSpy).not.toHaveBeenCalled();
  });

  it('AC5 — the same slot-0 play is inert when the build selects latestDeath', async () => {
    const scene = await bootScene();
    // The build-time flag selects the legacy mechanic: this spec must not
    // assert conveyor behaviour there, so it asserts the interaction is inert
    // and the legacy suite's invariants still hold.
    setProgressionMechanicOverride('latestDeath');
    const renderer = rendererOf(scene);
    setState(scene, shiftState());

    const stepSpy = vi.spyOn(scene.animator, 'playCascadeStep');
    const shiftAnimationSpy = vi.spyOn(scene.animator, 'shiftTimelineCards');
    const shiftBannerSpy = vi.spyOn(scene.boardRenderer, 'showTimelineShiftIndication');

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(0).legal).toBe(true);

    // No immediate resolution and no conveyor shift: the placement simply sits
    // on the contested slot and every other card stays where it was.
    expect(scene.turnController.lastImmediateResolution).toBeNull();
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(MIDDLE);
    expect(topOfStack(scene.risingState.board, 0, 'adversary')?.adversaryId).toBe('strongbow');
    expect(topOfStack(scene.risingState.board, 2, 'player')?.spiritId).toBe('cathal-crobhdearg');
    expect(topOfStack(scene.risingState.board, 4, 'adversary')?.adversaryId).toBe('king-john');
    expect(scene.turnController.isResolutionSequencePlaying).toBe(false);

    // No cascade presentation and no progressive transcript vocabulary.
    expect(stepSpy).not.toHaveBeenCalled();
    expect(shiftAnimationSpy).not.toHaveBeenCalled();
    expect(shiftBannerSpy).not.toHaveBeenCalled();
    expect(renderer.getBothCardVpIndications().size).toBe(0);
    expect(renderer.getTimelineShiftIndication()).toBeNull();
    expect(progressiveEventTypes(scene)).toEqual([]);
  });
});

// ── instantFaceOff disposal presentation (RISE-0MVPXOD4E009V20N) ──────
//
// The third mechanic routes through the same conveyor cascade, settle and
// end-check paths as `progressiveFaceOff`; only the pure rules disposal
// policy differs — every resolved card leaves the board. This block proves,
// in the **real** scene, that the disposal is presented through the existing
// surfaces only (no new SFX, no bespoke animation): the per-step fight beat
// is the last time the cards are on stage, the loser's portrait flips onto
// its owner's face-up discard pile and the winner's deck count grows on the
// settle repaint, and a `card-disposal` transcript event per moved card
// exposes the destination for assertions.

describe('TheRisingScene immediate-resolution disposal (instantFaceOff)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    // The file-level hook pins the legacy cadence; this nested hook runs after
    // it and selects the third mechanic.
    setProgressionMechanicOverride('instantFaceOff');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    if (game) game.destroy(true, false);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    vi.restoreAllMocks();
    localStorage.removeItem('tce-ui-reduced-motion');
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
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): RisingState {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
    return state;
  }

  /** Poll for an observable outcome, capped by the shared safety ceiling. */
  async function waitUntil(predicate: () => boolean): Promise<boolean> {
    return waitForCondition(predicate, SCENE_WAIT_WALL_LIMIT_MS);
  }

  const renderer = (scene: TheRisingScene) => scene.boardRenderer as unknown as {
    adversaryDiscardPile: {
      getSprite(): Phaser.GameObjects.Image;
      getCountText(): { text: string };
    };
    drawDeckPile: {
      getSprite(): Phaser.GameObjects.Image;
      getCountText(): { text: string };
    };
  };

  it('AC3/AC4 — a resolved step presents the loser on its discard pile and the winner at the deck bottom, transcribed with destinations', async () => {
    const scene = await bootScene();
    const piles = renderer(scene);
    // The same board as the shipped non-slot-0 spec (proven legal there):
    // strongbow holds slot 2 alone, king-john slot 4; ruaidri (strength 3,
    // d. 1198) is ordered-legal at slot 2 and contemporaneous with strongbow
    // (1130–1176), so the play contests and wins 3–2.
    setState(
      scene,
      sessionState({
        hand: [MIDDLE],
        drawDeck: [EARLIEST],
        adversaryHand: [],
        adversaryDeck: ['robert-fitzstephen'],
        board: [
          { player: [], adversary: [] },
          { player: [], adversary: [] },
          { player: [], adversary: [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] },
          { player: [], adversary: [] },
          { player: [], adversary: [{ adversaryId: 'king-john', eraId: 'norman-lordship' }] },
        ],
      }),
    );
    const deckCountBefore = piles.drawDeckPile.getCountText().text;

    expect(scene.turnController.handleHandCardClick(0).legal).toBe(true);
    expect(scene.turnController.handleBoardSlotClick(2).legal).toBe(true);

    // AC1 — the same cascade resolved: the contest is decided immediately, but
    // this time **both** cards leave the resolved slot.
    const resolution = scene.turnController.lastImmediateResolution;
    expect(resolution?.steps).toHaveLength(1);
    expect(scene.risingState.board[2]).toEqual({ player: [], adversary: [] });
    expect(topOfStack(scene.risingState.board, 4, 'adversary')?.adversaryId).toBe('king-john');

    // AC3 — the winner sits at the **bottom** of the player's draw deck (the
    // appended end, drawn last; the earlier deck order is untouched) and the
    // loser in the adversary's face-up discard pile.
    expect(scene.risingState.drawDeck[scene.risingState.drawDeck.length - 1]).toBe(MIDDLE);
    expect(scene.risingState.drawDeck.slice(0, -1)).toEqual([EARLIEST]);
    expect(scene.risingState.adversaryDiscard).toEqual(['strongbow']);

    // AC3 — the disposal is presented on the renderer's existing state-driven
    // surfaces: the loser's portrait flips face-up onto the adversary discard
    // pile (count 1, no card back) and the winner's deck count grew by one
    // without shuffling the pile.
    expect(await waitUntil(() => piles.adversaryDiscardPile.getSprite().texture.key.includes('strongbow')))
      .toBe(true);
    expect(piles.adversaryDiscardPile.getSprite().texture.key).not.toBe('rising-card-back-adversary');
    expect(piles.adversaryDiscardPile.getCountText().text).toBe('1');
    expect(piles.drawDeckPile.getCountText().text).toBe(String(Number(deckCountBefore) + 1));

    // AC4 — one transcript event per disposed card, naming the owner and the
    // destination, so specs can assert the presentation without re-deriving
    // the rules. The events land synchronously with the settle (no beat is
    // required for the record).
    const disposals = scene.transcriptRecorder
      .getTranscript()
      .events.filter((event) => event.type === 'card-disposal');
    expect(disposals).toEqual([
      expect.objectContaining({
        type: 'card-disposal',
        cascadeStep: 0,
        slotIndex: 2,
        cardId: MIDDLE,
        side: 'player',
        disposition: 'winner',
        destination: 'deck',
      }),
      expect.objectContaining({
        type: 'card-disposal',
        cascadeStep: 0,
        slotIndex: 2,
        cardId: 'strongbow',
        side: 'adversary',
        disposition: 'loser',
        destination: 'discard',
      }),
    ]);

    // The gated presentation still settles on the existing beats and releases:
    // the disposal added no beat of its own.
    expect(await waitUntil(() => !scene.turnController.isResolutionSequencePlaying)).toBe(true);
  });
});

/**
 * The card tooltip (RISE-0MVN2CN56000P3BO AC1/AC2/AC3).
 *
 * The character description left the card face and now lives in the engine's
 * shared DOM tooltip, which must carry every fact about the card. These
 * assertions run against the real scene: the face is inspected on the live
 * container, and the tooltip is located in the document the scene painted it
 * into.
 */
describe('TheRisingScene card tooltip (RISE-0MVN2CN56000P3BO)', () => {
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
    localStorage.removeItem('tce-ui-reduced-motion');
    localStorage.removeItem('tce-show-tooltips');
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
    // The scene preloads all 132 portrait assets; allow generous CI headroom.
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /**
   * The scene's DOM tooltip overlay (the shared TooltipManager's node).
   *
   * Each scene appends its own overlay, and `game.destroy()` in this suite's
   * teardown does not run the scene shutdown hook that would remove it, so an
   * earlier spec can leave a stale (hidden) overlay in `document.body`. The
   * newest matching node therefore belongs to the scene under test.
   */
  function tooltipNode(): HTMLElement | null {
    const overlays = Array.from(document.querySelectorAll('body > div')).filter((el) => {
      const div = el as HTMLElement;
      return div.style.pointerEvents === 'none' && div.style.zIndex === '2147483647';
    }) as HTMLElement[];
    return overlays.length > 0 ? overlays[overlays.length - 1] : null;
  }

  /** Collapse wrapped tooltip text to single-spaced prose for comparison. */
  function flatten(text: string | null | undefined): string {
    return (text ?? '').replace(/\s+/g, ' ').trim();
  }

  it('AC1 — the face paints no description, only an enlarged single-line date', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId);
    expect(spirit).toBeTruthy();
    const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;

    // The description band is gone from the face.
    expect(face.getByName(`card-summary-${spiritId}`)).toBeNull();

    // The dates stay, now at the enlarged font, at a single line.
    const dates = face.getByName(`card-dates-${spiritId}`) as Phaser.GameObjects.Text;
    expect(dates).toBeTruthy();
    expect(dates.text).toBe(spirit!.dateRange.label);
    expect(dates.style.fontSize).toBe(`${CARD_DATES_FONT_SIZE}px`);
    expect(dates.style.maxLines).toBe(1);
    expect(CARD_DATES_FONT_SIZE).toBeGreaterThanOrEqual(15);
  });

  it('AC2 — hovering a card shows the shared tooltip with every fact about it', async () => {
    // Tooltips default ON (the storage key is cleared for this spec).
    localStorage.removeItem('tce-show-tooltips');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === spiritId)!;
    const eraTitle = ROSTER.eras.find((era) => era.id === spirit.eraId)!.title;
    const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;

    // The scene owns one shared manager and the settings panel exposes the
    // standard Tooltips toggle now that cards carry a tooltip.
    expect(scene.tooltipManager).toBeTruthy();

    face.emit('pointerover', { worldX: 100, worldY: 100 });

    const node = tooltipNode();
    expect(node).toBeTruthy();
    expect(node!.style.display).toBe('block');

    const shown = flatten(node!.textContent);
    expect(shown).toContain(spirit.name);
    expect(shown).toContain(flatten(spirit.dateRange.label));
    expect(shown).toContain(flatten(eraTitle));
    expect(shown).toContain(`Strength: ${spirit.strength}`);
    expect(shown).toContain(flatten(spirit.summary));

    // Leaving the card dismisses the same tooltip — no second surface.
    face.emit('pointerout');
    expect(node!.style.display).toBe('none');
    expect(document.querySelectorAll('body > div').length).toBeGreaterThan(0);
  });

  it('AC1/AC2/AC4 — the tooltip carries the manifest-derived attribution for a sourced portrait and an emblem', async () => {
    localStorage.removeItem('tce-show-tooltips');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    /** Put one card in the player's hand, hover it and return the tooltip text. */
    function tooltipTextForCard(cardId: string): string {
      const state: RisingState = { ...scene.risingState, hand: [cardId] };
      scene.risingState = state;
      renderer.setState(state);
      renderer.refreshAll();

      const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;
      face.emit('pointerover', { worldX: 100, worldY: 100 });
      const node = tooltipNode();
      expect(node).toBeTruthy();
      expect(node!.style.display).toBe('block');
      const text = flatten(node!.textContent);
      face.emit('pointerout');
      expect(node!.style.display).toBe('none');
      return text;
    }

    // An in-house emblem card: the explicit CC0 credit is never blank, and it
    // points at the original in-house artwork rather than at a repository URL
    // (producer review, 2026-10-27).
    const emblemEntry = PORTRAIT_MANIFEST.entries.find(
      (entry) => entry.kind === 'emblem' && entry.side === 'spirit',
    )!;
    const emblemText = tooltipTextForCard(emblemEntry.cardId);
    expect(emblemText).toContain(`Source: ${emblemEntry.source}`);
    expect(emblemText).toContain(`Author: ${emblemEntry.author}`);
    expect(emblemText).toContain(`Licence: ${emblemEntry.licence}`);
    expect(emblemText).toContain(`Origin: ${EMBLEM_ORIGIN_STATEMENT}`);
    expect(emblemText).not.toContain('Portrait URL:');
    expect(emblemText.toLowerCase()).not.toContain('github');

    // A sourced portrait: every credit value matches its manifest entry, and
    // the complete sourceUrl reaches the player (rendered as text, never
    // dropped — the DOM overlay is non-interactive).
    const portraitEntry = PORTRAIT_MANIFEST.entries.find(
      (entry) => entry.kind === 'portrait' && entry.side === 'spirit',
    )!;
    const portraitText = tooltipTextForCard(portraitEntry.cardId);
    expect(portraitText).toContain(`Source: ${flatten(portraitEntry.source)}`);
    expect(portraitText).toContain(`Author: ${flatten(portraitEntry.author)}`);
    expect(portraitText).toContain(`Licence: ${flatten(portraitEntry.licence)}`);
    expect(portraitText.replace(/\s+/g, '')).toContain(portraitEntry.sourceUrl);
  });

  it('AC3 — the Settings "Tooltips" toggle suppresses the card tooltip', async () => {
    // Pre-seed the preference the settings panel loads at construction: with
    // tooltips OFF the manager must stay hidden on hover.
    localStorage.setItem('tce-show-tooltips', 'false');
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const face = renderer.handView.getSprites()[0] as Phaser.GameObjects.Container;

    expect(scene.settingsPanel.showTooltips).toBe(false);
    face.emit('pointerover', { worldX: 100, worldY: 100 });

    const node = tooltipNode();
    expect(node).toBeTruthy();
    expect(node!.style.display).toBe('none');
    face.emit('pointerout');
  });
});

// ── Rising rejection reason toast (RISE-0MVPXGKNR001EN3Y, AC1–AC6) ──
//
// Acceptance tests for the explanation every rejected Rising placement owes the
// player. The engine half (CG-0MVPXFHBZ004LGEB, core `dev` 34e0ab6d) renders the
// transient reason toast and `TheRisingAnimator.rejectPlacement` is the game's
// single rejection-feedback choke point; these specs pin what the game side must
// do with it:
//
//   - AC1 — the toast text equals `LegalityResult.reason` for an out-of-order
//     placement (naming the blocking slot and year) and for a non-contemporary
//     contest (naming the impossible pair), and no toast appears on a legal
//     placement;
//   - AC2 — every rejection path (hand-card click → slot click, board-slot click
//     with a selected card, drag-and-drop onto a slot / the drag-drop
//     `onIllegal` hook) routes its reason through `rejectPlacement`;
//   - AC4 — the toast appears, auto-dismisses after its dwell, is replaced
//     (never stacked) on a repeat rejection, and can be dismissed early;
//   - AC6 — under reduced motion the toast still appears, unobscured, holds for
//     its full dwell with no slide or fade, and the shake stays suppressed.
//
// The behaviour is supplied by the wiring child
// RISE-0MVPXGMQD0001DUI; these specs pin it green end to end.

describe('TheRisingScene rejection reason toast (RISE-0MVPXGKNR001EN3Y)', () => {
  /** Wall-clock ceiling for a toast to appear (a generous multiple of a frame). */
  const TOAST_APPEAR_LIMIT_MS = 2_000;

  /** Wall-clock ceiling for the toast to auto-dismiss once its dwell has run. */
  /**
   * Wall-clock ceiling for the toast to auto-dismiss once its dwell has run.
   *
   * The dwell is a Phaser timer event, and Phaser's clock is delta-clamped, so
   * on a starved host game time advances slower than wall time (see
   * `waitForRoundSequence`): a tight wall-clock window would race the clock
   * rather than test the behaviour. The shared scene-wait ceiling is used so
   * the assertion reports a genuinely stuck toast, never a slow host.
   */
  const TOAST_DWELL_LIMIT_MS = Math.max(
    ILLEGAL_MOVE_TOAST_DWELL_MS + 4_000,
    30_000,
  );

  const ASENATH = 'asenath-nicholson';

  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    if (game) game.destroy(true, false);
    game = null;
    localStorage.removeItem('tce-ui-reduced-motion');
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
    await waitForScene(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /** Replace the scene's state and repaint (the controller reads via closure). */
  function setState(scene: TheRisingScene, state: RisingState): void {
    scene.risingState = state;
    scene.turnController.uiPhase = 'idle';
    scene.turnController.selectedHandIndex = null;
    scene.turnController.refresh();
  }

  /** Simulate a full drag gesture from (sx,sy) to (dx,dy) at scene coordinates. */
  async function simulateDrag(
    scene: TheRisingScene,
    sx: number,
    sy: number,
    dx: number,
    dy: number,
  ): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const at = (type: string, x: number, y: number) =>
      canvas.dispatchEvent(new MouseEvent(type, {
        clientX: rect.left + (x / scene.scale.width) * rect.width,
        clientY: rect.top + (y / scene.scale.height) * rect.height,
        bubbles: true, cancelable: true, view: window, button: 0,
      }));
    at('mousedown', sx, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    at('mousemove', sx + 6, sy);
    await new Promise((resolve) => setTimeout(resolve, 30));
    at('mousemove', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 80));
    at('mouseup', dx, dy);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  /**
   * The live reason toasts on the scene, read from the display list at the
   * shared toast depth — the same surface the player sees, so a wrong depth
   * (an obscured toast) fails the spec.
   */
  function toastsIn(scene: TheRisingScene): Phaser.GameObjects.Text[] {
    return scene.children.list.filter(
      (child): child is Phaser.GameObjects.Text =>
        child instanceof Phaser.GameObjects.Text
        && child.depth === ILLEGAL_MOVE_TOAST_DEPTH,
    );
  }

  /** The text of each live reason toast (empty when none is shown). */
  function toastTexts(scene: TheRisingScene): string[] {
    return toastsIn(scene).map((toast) => toast.text);
  }

  /**
   * A board where the player's ruaidri-ua-conchobair (d. 1198) holds slot 1 and
   * the hand holds aoife-mac-murrough (d. 1188): slots 2–4 are out of order, so
   * a play into slot 3 is rejected with copy naming slot 1 and the year 1198.
   */
  function orderedRejectionState(): RisingState {
    const base = sessionState({
      hand: [LATEST],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['henry-ii', 'henry-ii', 'henry-ii', 'henry-ii', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 1
        ? { ...slot, player: [{ spiritId: MIDDLE, eraId: 'norman-lordship', year: 1116 }] }
        : slot,
    );
    return { ...base, board };
  }

  /**
   * A board where the adversary's henry-ii (1133–1189) holds slot 1 and the hand
   * holds asenath-nicholson (1792–1855): the two could never have been alive at
   * the same time, so contesting slot 1 is rejected with the coexistence copy
   * naming both figures.
   */
  function coexistenceRejectionState(): RisingState {
    const base = sessionState({
      hand: [ASENATH],
      drawDeck: ['art-macmurrough-kavanagh'],
      adversaryDeck: ['robert-fitzstephen'],
      adversaryHand: ['strongbow', 'strongbow', 'strongbow', 'strongbow', 'strongbow'],
    });
    const board = base.board.map((slot, index) =>
      index === 1
        ? { ...slot, adversary: [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }] }
        : slot,
    );
    return { ...base, board };
  }

  it('AC1/AC2 — a hand-card click then an out-of-order slot click shows the exact rules reason and routes it through rejectPlacement', async () => {
    const scene = await bootScene();
    const state = orderedRejectionState();
    setState(scene, state);
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    // Hand-card click: select the only card.
    const selected = scene.turnController.handleHandCardClick(0);
    expect(selected.legal).toBe(true);

    // Board-slot click with a selected card: slot 3 reverses the timeline.
    const rejected = scene.turnController.handleBoardSlotClick(3);
    expect(rejected.legal).toBe(false);
    const reason = rejected.legal ? '' : rejected.reason;
    expect(reason).toContain('slot 1');
    expect(reason).toContain('1198');

    // The reason travels through the single rejection-feedback choke point.
    // The choke point receives the card being rejected and the exact reason
    // (extra trailing arguments — such as a completion callback — are allowed).
    const chokePointCall = rejectSpy.mock.calls.at(-1) ?? [];
    expect(chokePointCall[0]).toBeTruthy();
    expect(chokePointCall[1]).toBe(reason);

    // …and the toast shows the rules-layer sentence verbatim (AC1).
    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    expect(toastTexts(scene)).toContain(reason);
    expect(scene.risingState.board[3]?.player).toEqual([]);
  });

  it('AC1/AC2 — a board-slot click with a selected card into a non-contemporary slot shows the coexistence reason', async () => {
    const scene = await bootScene();
    const state = coexistenceRejectionState();
    setState(scene, state);
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    scene.turnController.handleHandCardClick(0);
    const rejected = scene.turnController.handleBoardSlotClick(1);
    expect(rejected.legal).toBe(false);
    const reason = rejected.legal ? '' : rejected.reason;
    // The copy names the impossible pair (AC1b).
    expect(reason).toContain('Henry II');
    expect(reason).toContain('alive at the same time');

    // The choke point receives the card being rejected and the exact reason
    // (extra trailing arguments — such as a completion callback — are allowed).
    const chokePointCall = rejectSpy.mock.calls.at(-1) ?? [];
    expect(chokePointCall[0]).toBeTruthy();
    expect(chokePointCall[1]).toBe(reason);
    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    expect(scene.risingState.board[1]?.player).toEqual([]);
  });

  it('AC2 — dragging a hand card onto an out-of-order slot rejects through the drag-drop onIllegal hook with a reason toast', async () => {
    const scene = await bootScene();
    const state = orderedRejectionState();
    setState(scene, state);
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    // The reason the zone refusal carries is the rules reason for that play.
    const expected = applyPlay(state, LATEST, 3);
    expect(expected.result.legal).toBe(false);
    const reason = expected.result.legal ? '' : expected.result.reason;

    const source = scene.boardRenderer.handView.getBasePosition(0);
    const target = scene.boardRenderer.boardSlots()[3];
    expect(source).toBeTruthy();
    await simulateDrag(scene, source!.x, source!.y, target.x, target.y);

    // The card snaps back and the drag-drop onIllegal hook explains why.
    expect(scene.risingState.board[3]?.player).toEqual([]);
    expect(scene.risingState.hand).toContain(LATEST);
    // The choke point receives the card being rejected and the exact reason
    // (extra trailing arguments — such as a completion callback — are allowed).
    const chokePointCall = rejectSpy.mock.calls.at(-1) ?? [];
    expect(chokePointCall[0]).toBeTruthy();
    expect(chokePointCall[1]).toBe(reason);
    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
  });

  it('AC1 — a legal placement shows no reason toast', async () => {
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    const rejectSpy = vi.spyOn(scene.turnController.animator, 'rejectPlacement');

    scene.turnController.handleHandCardClick(0);
    const accepted = scene.turnController.handleBoardSlotClick(0);
    expect(accepted.legal).toBe(true);
    expect(topOfStack(scene.risingState.board, 0, 'player')?.spiritId).toBe(LATEST);

    // Nothing was rejected, so nothing is explained.
    expect(rejectSpy).not.toHaveBeenCalled();
    expect(toastTexts(scene)).toEqual([]);
  });

  it('AC4 — the toast auto-dismisses after its dwell', async () => {
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    scene.turnController.handleHandCardClick(0);
    const rejected = scene.turnController.handleBoardSlotClick(3);
    const reason = rejected.legal ? '' : rejected.reason;

    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    const shownAt = Date.now();

    // Completion-driven wait: the observable outcome is the toast leaving the
    // display list, not a fixed sleep.
    expect(
      await waitForCondition(() => toastsIn(scene).length === 0, TOAST_DWELL_LIMIT_MS),
    ).toBe(true);
    expect(Date.now() - shownAt).toBeGreaterThanOrEqual(ILLEGAL_MOVE_TOAST_DWELL_MS - 100);
  });

  it('AC4 — a repeat rejection replaces the toast instead of stacking a second one', async () => {
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    scene.turnController.handleHandCardClick(0);

    const first = scene.turnController.handleBoardSlotClick(3);
    const firstReason = first.legal ? '' : first.reason;
    expect(
      await waitForCondition(() => toastTexts(scene).includes(firstReason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);

    // A second rejection inside the dwell window carries different copy.
    const second = scene.turnController.handleBoardSlotClick(4);
    const secondReason = second.legal ? '' : second.reason;
    expect(secondReason).not.toBe(firstReason);

    expect(
      await waitForCondition(() => toastTexts(scene).includes(secondReason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);
    // Exactly one toast is live, showing the newest reason — never two.
    expect(toastTexts(scene)).toEqual([secondReason]);
  });

  it('AC4 — the toast can be dismissed early through the shared dismiss API', async () => {
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    scene.turnController.handleHandCardClick(0);
    const rejected = scene.turnController.handleBoardSlotClick(3);
    const reason = rejected.legal ? '' : rejected.reason;

    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);

    dismissIllegalMoveToast(scene);
    expect(toastsIn(scene)).toEqual([]);
  });

  it('AC6 — under reduced motion the toast appears, holds its full dwell with no slide or fade, and the shake is suppressed', async () => {
    // The in-game preference the animator reads at construction.
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    const scene = await bootScene();
    setState(scene, orderedRejectionState());
    const animator = scene.turnController.animator as unknown as { reducedMotion: boolean };
    expect(animator.reducedMotion).toBe(true);

    scene.turnController.handleHandCardClick(0);
    // Reduced motion suppresses the shake: the rejection schedules no tween.
    const addSpy = vi.spyOn(scene.tweens, 'add');
    const rejected = scene.turnController.handleBoardSlotClick(3);
    expect(rejected.legal).toBe(false);
    const reason = rejected.legal ? '' : rejected.reason;
    expect(addSpy).not.toHaveBeenCalled();

    expect(
      await waitForCondition(() => toastTexts(scene).includes(reason), TOAST_APPEAR_LIMIT_MS),
    ).toBe(true);

    // Sample the live toast across its whole dwell: it must stay at its anchor,
    // fully opaque (no slide, no fade) until it auto-dismisses.
    const samples: Array<{ x: number; y: number; alpha: number }> = [];
    const shownAt = Date.now();
    const gone = await waitForCondition(() => {
      const live = toastsIn(scene);
      if (live.length === 0) return true;
      samples.push({ x: live[0].x, y: live[0].y, alpha: live[0].alpha });
      return false;
    }, TOAST_DWELL_LIMIT_MS);

    expect(gone).toBe(true);
    expect(samples.length).toBeGreaterThan(0);
    for (const sample of samples) {
      expect(sample.x).toBe(GAME_W / 2);
      expect(sample.y).toBe(ILLEGAL_MOVE_TOAST_Y);
      expect(sample.alpha).toBe(1);
    }
    // It persisted for the full dwell rather than fading out early.
    expect(Date.now() - shownAt).toBeGreaterThanOrEqual(ILLEGAL_MOVE_TOAST_DWELL_MS - 100);
  });
});
