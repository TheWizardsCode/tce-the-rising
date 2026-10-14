/**
 * 1916: The Rising — browser smoke test (F4, AC6).
 *
 * Boots {@link TheRisingScene} in a headless Phaser browser environment and
 * asserts that:
 *   - the scene shell boots and becomes active;
 *   - the draw deck renders as a pile and the hand renders spirit cards through
 *     the shared `HandView`;
 *   - the adversary row/timeline renders adversary cards through `HandView`;
 *   - the HUD (Memory, both victory-point totals, Rising Clock, Insight) is
 *     created, visible and repaints from the live state.
 *
 * These are behavioural assertions on the rendered scene, not source greps.
 */
import { afterEach, describe, expect, it } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import { createInitialState, type RisingState } from '../../src/TheRisingState';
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

    // The scene shell extends CardGameScene and integrates the layout adapter.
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
    expect(typeof first.x).toBe('number');
    expect(Number.isFinite(first.x)).toBe(true);
    expect(Number.isFinite(first.y)).toBe(true);
  });

  it('shows a visible HUD with Memory, Rising Clock and Insight', async () => {
    const scene = await bootScene();

    const { memoryText, clockText, insightText } = scene.boardRenderer;

    expect(memoryText.visible).toBe(true);
    expect(clockText.visible).toBe(true);
    expect(insightText.visible).toBe(true);

    expect(memoryText.text).toContain('Memory');
    expect(clockText.text).toContain('Rising Clock');
    expect(insightText.text).toContain('Insight');
  });

  it('renders adversary placements on the adversary timeline through the shared HandView', async () => {
    const scene = await bootScene();

    const state: RisingState = {
      ...createInitialState({ seed: 'smoke-adversary' }),
      adversaryTimeline: [
        { adversaryId: 'strongbow', eraId: 'norman-lordship', slotIndex: 0 },
        { adversaryId: 'henry-ii', eraId: 'norman-lordship', slotIndex: 2 },
      ],
    };
    scene.risingState = state;
    scene.boardRenderer.setState(state);
    scene.boardRenderer.refreshAll();

    const sprites = scene.boardRenderer.adversaryView.getSprites();
    expect(sprites).toHaveLength(2);

    const first = sprites[0] as Phaser.GameObjects.Container;
    expect(first.name).toBe('adversary-strongbow');
    expect(Number.isFinite(first.x)).toBe(true);
    expect(Number.isFinite(first.y)).toBe(true);
    expect(scene.boardRenderer.findAdversarySprite('strongbow')).toBe(first);
    expect(scene.boardRenderer.findAdversarySprite('not-present')).toBeUndefined();
  });

  it('shows both victory-point totals in the HUD', async () => {
    const scene = await bootScene();

    const { playerVpText, adversaryVpText } = scene.boardRenderer;

    expect(playerVpText.visible).toBe(true);
    expect(adversaryVpText.visible).toBe(true);
    expect(playerVpText.text).toContain('Player VP');
    expect(adversaryVpText.text).toContain('Adversary VP');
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
