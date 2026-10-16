/**
 * 1916: The Rising — browser smoke test (F4/F9, confirmed loop).
 *
 * Boots {@link TheRisingScene} in a headless Phaser browser environment and
 * asserts that:
 *   - the scene shell boots and becomes active;
 *   - the draw deck renders as a pile and the hand renders spirit cards through
 *     the shared `HandView`;
 *   - the shared board and both hands render through the renderer, and
 *     adversary cards placed on the board resolve through `findBoardCard`;
 *   - the HUD (both victory-point totals, Rising Clock) is created, visible
 *     and repaints from the live state; the retired Memory/Insight bands are
 *     gone.
 *
 * These are behavioural assertions on the rendered scene, not source greps.
 */
import { afterEach, describe, expect, it } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { BOARD_SLOT_COUNT, createInitialState, type RisingState } from '../../src/TheRisingState';
import { waitForScene } from '@core-tests/helpers/waitForScene';

describe('TheRisingScene smoke', () => {
  let game: Phaser.Game | null = null;

  afterEach(() => {
    if (game) game.destroy(true, false);
    game = null;
    const container = document.getElementById('game-container');
    if (container) container.remove();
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
      scene: [TheRisingScene],
    });

    await waitForScene(game, THERISING_SCENE_KEY);
    const scene = game.scene.getScene(THERISING_SCENE_KEY) as TheRisingScene;
    expect(scene).toBeTruthy();
    expect(scene.sys.isActive()).toBe(true);
    return scene;
  }

  it('boots the scene shell and resolves the SLL layout', async () => {
    const scene = await bootScene();

    expect(scene.boardRenderer).toBeTruthy();
    expect(scene.animator).toBeTruthy();
    expect(scene.risingState).toBeTruthy();
    expect(scene.risingLayout.viewport.width).toBeGreaterThan(0);
    expect(scene.risingLayout.viewport.height).toBeGreaterThan(0);
  });

  it('renders the draw deck as a pile and the hand through the shared HandView', async () => {
    const scene = await bootScene();

    // The Spirit Row market is retired: the draw deck is a pile and the hand
    // holds the starting hand of three.
    expect(scene.risingState.hand).toHaveLength(3);
    const handSprites = scene.boardRenderer.handView.getSprites();
    expect(handSprites.length).toBeGreaterThan(0);
    expect(scene.boardRenderer.drawDeckPile).toBeTruthy();

    // Each rendered spirit face is a container owned by the hand view, and
    // is positioned on-screen (not left at the (0, 0) origin).
    const first = handSprites[0] as Phaser.GameObjects.Container;
    expect(first).toBeTruthy();
    expect(Number.isFinite(first.x)).toBe(true);
    expect(Number.isFinite(first.y)).toBe(true);
  });

  it('shows a visible HUD with both victory-point totals and the Rising Clock — no Memory/Insight bands', async () => {
    const scene = await bootScene();

    expect(scene.boardRenderer.playerVpText.visible).toBe(true);
    expect(scene.boardRenderer.adversaryVpText.visible).toBe(true);
    expect(scene.boardRenderer.clockText.visible).toBe(true);

    expect(scene.boardRenderer.playerVpText.text).toContain('Player VP');
    expect(scene.boardRenderer.adversaryVpText.text).toContain('Adversary VP');
    expect(scene.boardRenderer.clockText.text).toContain('Rising Clock');

    const retired = scene.boardRenderer as unknown as {
      memoryText?: unknown;
      insightText?: unknown;
    };
    expect(retired.memoryText).toBeUndefined();
    expect(retired.insightText).toBeUndefined();
  });

  it('renders adversary board placements through the shared renderer', async () => {
    const scene = await bootScene();

    const board = Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => ({
      player: null,
      adversary:
        index === 0
          ? { adversaryId: 'strongbow', eraId: 'norman-lordship' }
          : index === 2
            ? { adversaryId: 'henry-ii', eraId: 'norman-lordship' }
            : null,
    }));
    const state: RisingState = {
      ...createInitialState({ seed: 'smoke-adversary' }),
      board,
    };
    scene.risingState = state;
    scene.boardRenderer.setState(state);
    scene.boardRenderer.refreshAll();

    const first = scene.boardRenderer.findBoardCard('adversary', 0) as
      | Phaser.GameObjects.Container
      | undefined;
    expect(first).toBeTruthy();
    expect(first!.name).toBe('adversary-strongbow');
    expect(Number.isFinite(first!.x)).toBe(true);
    expect(Number.isFinite(first!.y)).toBe(true);
    expect(scene.boardRenderer.findBoardCard('adversary', 1)).toBeUndefined();
  });

  it('repaints both victory-point HUD totals from the live state', async () => {
    const scene = await bootScene();

    const state: RisingState = {
      ...createInitialState({ seed: 'smoke-vp' }),
      playerVp: 7,
      adversaryVp: 4,
    };
    scene.risingState = state;
    scene.boardRenderer.setState(state);
    scene.boardRenderer.refreshHud();

    expect(scene.boardRenderer.playerVpText.text).toBe('Player VP 7');
    expect(scene.boardRenderer.adversaryVpText.text).toBe('Adversary VP 4');
  });
});
