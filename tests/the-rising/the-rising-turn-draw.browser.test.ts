/**
 * 1916: The Rising — the scene's turn-boundary auto-draw browser proof
 * (RISE-0MXN5P9N400284LC, parent RISE-0MXN027SG002QVJ9 AC1–AC5).
 *
 * Boots the real {@link TheRisingScene} in the headless Phaser browser and
 * asserts the wiring end to end:
 *
 *   - AC5 (flag on) — a fresh session's player turn opens with the hand
 *     already grown by the automatic draw and the deck never clicked; the HUD
 *     **End turn** button is visible and enabled, and pressing it hands the
 *     round to the adversary, whose round completes and auto-draws the next
 *     player turn;
 *   - AC5 (flag off) — no automatic draw (the deck click is still required)
 *     and no End turn button exists at all;
 *   - AC2/AC3 — the same session seam (`startSession`, shared by a fresh
 *     session, a resumed checkpoint and Play Again) auto-draws a turn that
 *     opens in `idle`, never a resumed turn already parked in `draw` or a
 *     mid-turn checkpoint (`place`), and replay mode (`?mode=replay`) never
 *     auto-draws.
 *
 * Reduced motion is enabled so each deal presentation settles on its own
 * short beat; every outcome is awaited through the bounded condition helper
 * (never a fixed sleep).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { RISING_END_TURN_BUTTON_NAME } from '../../src/scenes/TheRisingRenderer';
import { waitForSceneBounded } from '../helpers/sceneBoot';
import { TheRisingAnimator } from '../../src/scenes/TheRisingAnimator';
import { destroyPhaserGame } from '@core-tests/helpers/phaserCanvasPool';
import { SaveLoadStore } from '@core-engine';
import { clearTurnCheckpoint, loadTurnCheckpoint } from '../../src/TheRisingSaveLoad';
import {
  STARTING_HAND_SIZE,
  createInitialState,
  type RisingState,
} from '../../src/TheRisingState';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import {
  resetTurnDrawOverride,
  setTurnDrawOverride,
} from '../../src/TheRisingTurnDraw';

/** The wall-clock ceiling for an observable scene outcome to arrive. */
const WAIT_WALL_LIMIT_MS = 40_000;
/** How often the bounded condition helper re-checks its predicate. */
const WAIT_POLL_INTERVAL_MS = 25;

/** The page URL captured before any test edits its query string. */
const ORIGINAL_HREF = window.location.href;

/** Wait for an observable predicate, capped by a wall-clock ceiling. */
async function waitForCondition(
  predicate: () => boolean,
  wallLimitMs = WAIT_WALL_LIMIT_MS,
): Promise<boolean> {
  const deadline = Date.now() + wallLimitMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, WAIT_POLL_INTERVAL_MS));
  }
  return predicate();
}

/** Toggle `?mode=replay` on the page URL (read by `detectReplayMode`). */
function setReplayQuery(on: boolean): void {
  const url = new URL(ORIGINAL_HREF);
  if (on) url.searchParams.set('mode', 'replay');
  else url.searchParams.delete('mode');
  window.history.replaceState(null, '', url.toString());
}

/** A small fixture state with an explicit hand/deck split and phase. */
function fixtureState(
  overrides: {
    readonly hand?: readonly string[];
    readonly drawDeck?: readonly string[];
    readonly adversaryDeck?: readonly string[];
    readonly phase?: RisingState['phase'];
  } = {},
): RisingState {
  const hand = overrides.hand ?? [];
  const drawDeck = overrides.drawDeck ?? [ROSTER.spirits[0]!.id, ROSTER.spirits[1]!.id];
  const base = createInitialState({
    seed: 'turn-draw-browser',
    // `createInitialState` consumes an explicit starting hand from the front
    // of an explicit draw deck, so compose the two into one deck stream: the
    // hand is dealt first and the remaining deck lands exactly as requested.
    drawDeck: [...hand, ...drawDeck],
    startingHand: hand,
    adversaryDeck: overrides.adversaryDeck ?? ['blackshade'],
    adversaryHand: [],
  });
  return overrides.phase ? { ...base, phase: overrides.phase } : base;
}

describe('TheRisingScene turn-boundary auto-draw (RISE-0MXN5P9N400284LC)', () => {
  let game: Phaser.Game | null = null;

  beforeEach(async () => {
    localStorage.setItem('tce-ui-reduced-motion', 'true');
    await clearTurnCheckpoint(new SaveLoadStore());
  });

  afterEach(async () => {
    destroyPhaserGame(game);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
    setReplayQuery(false);
    resetTurnDrawOverride();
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
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
    return game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
  }

  /** Dispatch a native DOM click (mousedown + mouseup) at scene coordinates. */
  async function dispatchClick(
    scene: TheRisingScene,
    sceneX: number,
    sceneY: number,
  ): Promise<void> {
    const canvas = document.querySelector('#game-container canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new MouseEvent('mousedown', {
        clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
        clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    canvas.dispatchEvent(
      new MouseEvent('mouseup', {
        clientX: rect.left + (sceneX / scene.scale.width) * rect.width,
        clientY: rect.top + (sceneY / scene.scale.height) * rect.height,
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  /**
   * Wait for the session-boundary auto-draw to land. Since
   * RISE-0MY63OT830083SLM the draw is gated behind the async checkpoint check,
   * so it settles a tick after the scene boots even with no checkpoint.
   */
  async function waitForBootDraw(scene: TheRisingScene): Promise<void> {
    expect(
      await waitForCondition(
        () => scene.risingState.hand.length === STARTING_HAND_SIZE + 1,
      ),
    ).toBe(true);
  }

  /**
   * Wait until the player's automatic draw presentation has settled: the
   * controller's End turn gate re-opens only once the deal's completion
   * callback has cleared the in-flight draw (the reduced-motion 50 ms beat).
   */
  async function waitForDrawSettled(scene: TheRisingScene): Promise<void> {
    expect(
      await waitForCondition(() => scene.turnController.isEndTurnEnabled),
    ).toBe(true);
  }

  it('AC5 — under the flag a fresh session opens with the auto-draw done, never clicking the deck', async () => {
    const scene = await bootScene();
    await waitForBootDraw(scene);

    // The starting hand of three plus exactly the front deck card drawn at the
    // session boundary — no deck click was dispatched.
    expect(scene.risingState.hand).toHaveLength(STARTING_HAND_SIZE + 1);
    expect(scene.risingState.turn).toBe(0);
    // The automatic draw parks the turn in the `draw` phase.
    expect(scene.risingState.phase).toBe('draw');

    // The drawn card is exactly the front of the seeded deck: reconstruct the
    // fresh state for the same seed and compare.
    const reference = createInitialState({ seed: scene.risingState.seed });
    expect(scene.risingState.hand).toEqual([
      ...reference.hand,
      reference.drawDeck[0],
    ]);
    expect(scene.risingState.drawDeck).toEqual(reference.drawDeck.slice(1));

    // Let the deal presentation complete (its completion settle is the second
    // settle of the session-boundary draw, so it is the one that would write
    // a checkpoint): the session-boundary draw is not a settled player
    // action, so a fresh session must not seed the slot the resume check is
    // about to read.
    await waitForDrawSettled(scene);
    expect(await loadTurnCheckpoint(new SaveLoadStore())).toBeNull();
  });

  it('AC5 — the End turn button is visible and enabled, and a press hands the round to the adversary and auto-draws the next player turn', async () => {
    const scene = await bootScene();
    await waitForBootDraw(scene);
    await waitForDrawSettled(scene);
    const handAfterBoot = scene.risingState.hand.length;

    const button = scene.boardRenderer.getEndTurnButton();
    expect(button).toBeTruthy();
    expect(button!.name).toBe(RISING_END_TURN_BUTTON_NAME);
    expect(button!.visible).toBe(true);
    expect(button!.alpha).toBe(1);
    const background = button!.list?.[0] as Phaser.GameObjects.Rectangle;
    expect(background.input?.enabled).toBe(true);

    const layout = scene.boardRenderer.getLayout();
    const turnBefore = scene.risingState.turn;
    await dispatchClick(scene, layout.endTurn.center.x, layout.endTurn.center.y);

    // The pass settled the player's turn and handed the round to the
    // adversary, whose round advances the turn clock (the pass and the
    // adversary's settled play both increment it, so wait for forward progress
    // rather than one transient value).
    expect(
      await waitForCondition(() => scene.risingState.turn > turnBefore),
    ).toBe(true);
    // The adversary moved: it drew and placed a card on the empty board.
    expect(
      await waitForCondition(() =>
        scene.risingState.board.some((slot) => slot.adversary.length > 0),
      ),
    ).toBe(true);
    // The round boundary auto-drew the player's new turn: the hand grew by one
    // (no deck click), back under the cap and parked in the `draw` phase.
    expect(
      await waitForCondition(
        () =>
          scene.risingState.phase === 'draw' &&
          scene.risingState.hand.length >= Math.min(handAfterBoot + 1, 5),
      ),
    ).toBe(true);
    // The auto-draw presentation settles and the End turn gate re-opens.
    await waitForDrawSettled(scene);
  });

  it('AC5 — with the flag off the deck click is still required and no End turn button exists', async () => {
    setTurnDrawOverride(false);
    const scene = await bootScene();

    // No automatic draw: the hand holds only the dealt starting hand.
    expect(scene.risingState.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(scene.risingState.phase).toBe('idle');
    // No End turn button exists at all.
    expect(scene.boardRenderer.getEndTurnButton()).toBeNull();

    const handBefore = scene.risingState.hand.length;
    const layout = scene.boardRenderer.getLayout();
    await dispatchClick(scene, layout.drawDeck.center.x, layout.drawDeck.center.y);

    // The manual deck click still draws the front card.
    expect(
      await waitForCondition(() => scene.risingState.hand.length === handBefore + 1),
    ).toBe(true);
  });

  it('AC2/AC3 — a resumed idle turn auto-draws once, a resumed turn parked in draw and a mid-turn checkpoint draw nothing', async () => {
    const scene = await bootScene();
    // Let the boot session's deferred automatic draw land and its presentation
    // complete before the first rebuild: a pending deal completion would
    // repaint the torn-down session's renderer.
    await waitForBootDraw(scene);
    await waitForDrawSettled(scene);
    const internals = scene as unknown as {
      startSession: (state: RisingState) => void;
    };

    const front = ROSTER.spirits[0]!;
    const next = ROSTER.spirits[1]!;

    // A resumed checkpoint opening a fresh player turn (idle): draws once.
    internals.startSession(
      fixtureState({ hand: [], drawDeck: [front.id, next.id], phase: 'idle' }),
    );
    expect(scene.risingState.hand).toEqual([front.id]);
    expect(scene.risingState.drawDeck).toEqual([next.id]);
    expect(scene.risingState.phase).toBe('draw');
    // Let the session-boundary draw's presentation complete before rebuilding
    // the session (the next `startSession` tears the controller down).
    await waitForDrawSettled(scene);

    // A resumed checkpoint of a turn already parked in `draw` (the card was
    // already drawn): must not draw a second card.
    internals.startSession(
      fixtureState({
        hand: [front.id],
        drawDeck: [next.id],
        phase: 'draw',
      }),
    );
    expect(scene.risingState.hand).toEqual([front.id]);
    expect(scene.risingState.drawDeck).toEqual([next.id]);

    // A mid-turn checkpoint (`place`): must not draw.
    internals.startSession(
      fixtureState({
        hand: [front.id],
        drawDeck: [next.id],
        phase: 'place',
      }),
    );
    expect(scene.risingState.hand).toEqual([front.id]);
    expect(scene.risingState.drawDeck).toEqual([next.id]);
  });

  it('producer review — the turn-start automatic draw plays the half-speed animated draw at both boundaries', async () => {
    // Normal motion: the draw must animate (not snap) and take the slowed
    // 0.5x-speed duration. The reduced-motion setting the other specs use is
    // cleared for this one.
    localStorage.removeItem('tce-ui-reduced-motion');
    const dealSpy = vi.spyOn(TheRisingAnimator.prototype, 'dealFromMarket');
    const scene = await bootScene();
    await waitForBootDraw(scene);
    await waitForDrawSettled(scene);
    dealSpy.mockClear();

    // ── A session start auto-draw animates ──
    const internals = scene as unknown as {
      startSession: (state: RisingState) => void;
    };
    const front = ROSTER.spirits[0]!;
    const next = ROSTER.spirits[1]!;
    internals.startSession(
      fixtureState({
        hand: [],
        drawDeck: [front.id, next.id],
        // Three adversary cards keep the adversary mobile through its round
        // (one drawn, one played, one still in deck), so the round boundary
        // opens the next player turn instead of ending the match.
        adversaryDeck: ADVERSARIES.slice(0, 3).map((adversary) => adversary.id),
        phase: 'idle',
      }),
    );
    // The commit applied immediately and started the reveal flight; the End
    // turn gate stays closed until the 1.28s presentation lands.
    expect(scene.risingState.hand).toEqual([front.id]);
    expect(scene.turnController.isEndTurnEnabled).toBe(false);
    expect(dealSpy).toHaveBeenCalledTimes(1);
    const sessionCall = dealSpy.mock.calls[0]?.[0] as { reveal?: boolean } | undefined;
    expect(sessionCall?.reveal).toBe(true);
    const drawnSprite = scene.boardRenderer.findSpiritSprite('hand', front.id) as
      | (Phaser.GameObjects.GameObject & { getByName?: (name: string) => unknown })
      | undefined;
    expect(drawnSprite).toBeTruthy();
    expect(drawnSprite!.getByName?.(`card-back-overlay-${front.id}`)).toBeTruthy();
    await waitForDrawSettled(scene);

    // ── The round boundary auto-draw animates again ──
    dealSpy.mockClear();
    const layout = scene.boardRenderer.getLayout();
    const turnBefore = scene.risingState.turn;
    await dispatchClick(scene, layout.endTurn.center.x, layout.endTurn.center.y);
    expect(
      await waitForCondition(
        () =>
          scene.risingState.turn > turnBefore &&
          scene.risingState.phase === 'draw' &&
          dealSpy.mock.calls.length > 0,
      ),
    ).toBe(true);
    const boundaryCall = dealSpy.mock.calls[0]?.[0] as { reveal?: boolean } | undefined;
    expect(boundaryCall?.reveal).toBe(true);
    await waitForDrawSettled(scene);
  });

  it('AC3 — replay mode never auto-draws the session turn', async () => {
    setReplayQuery(true);
    const scene = await bootScene();

    // No automatic draw: only the dealt starting hand stands.
    expect(scene.risingState.hand).toHaveLength(STARTING_HAND_SIZE);
    expect(scene.risingState.phase).toBe('idle');
  });
});
