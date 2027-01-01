/**
 * 1916: The Rising — browser smoke test (F4/F9, confirmed loop).
 *
 * Boots {@link TheRisingScene} in a headless Phaser browser environment and
 * asserts that:
 *   - the scene shell boots and becomes active;
 *   - the draw decks render as piles — the player's in the bottom-left corner
 *     with the green game back, the adversary's at the left edge level with its
 *     hand with the orange back — and both counts are bare numerals;
 *   - the four band captions ("Draw Deck", "Adversary Hand", "Shared Board",
 *     "Your Hand") are gone;
 *   - the shared board and both hands render through the renderer, and
 *     adversary cards placed on the board resolve through `findBoardCard`;
 *   - the HUD (both victory-point totals) is created, visible
 *     and repaints from the live state; the retired Memory/Insight bands are
 *     gone.
 *
 * These are behavioural assertions on the rendered scene, not source greps.
 */
import { afterEach, describe, expect, it } from 'vitest';
import Phaser from 'phaser';
import { TheRisingScene, THERISING_SCENE_KEY } from '../../src/scenes/TheRisingScene';
import {
  TheRisingRenderer,
  RISING_CARD_H,
  RISING_CARD_W,
} from '../../src/scenes/TheRisingRenderer';
import {
  RISING_ADVERSARY_BACK_KEY,
  RISING_PLAYER_BACK_KEY,
} from '../../src/scenes/TheRisingDeckAssets';
import {
  RISING_ARENA_BACKDROP_KEY,
  RISING_ARENA_ROW_DEPTH,
} from '../../src/scenes/TheRisingConstants';
import { waitForBounded } from '../helpers/waitForBounded';
import { resetRevealAdversaryHandToolState } from '../../src/scenes/debug/revealAdversaryTool';
import { BOARD_SLOT_COUNT, HAND_CAP, createInitialState, type RisingState } from '../../src/TheRisingState';
import { resolveZoneBounds } from '../../src/scenes/TheRisingLayoutAdapter';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';
import { portraitTextureKey } from '../../src/TheRisingPortraits';
import { ensurePortraitTextureFallbacks } from '../../src/scenes/TheRisingPortraitAssets';
import { waitForSceneBounded } from '../helpers/sceneBoot';
import { waitForCondition } from '@core-tests/helpers/waitForCondition';
import { destroyPhaserGame } from '@core-tests/helpers/phaserCanvasPool';

/**
 * Ceiling for the arena-backdrop fade to report completion.
 *
 * The fade's nominal duration is 500 ms; this is 40x that, so a host whose
 * render loop is starved by several concurrent suites still passes, while a
 * genuinely stuck tween fails here, below the browser project's configured
 * `testTimeout` (240 s, `vite.config.ts`), so it surfaces as this diagnostic
 * rather than an opaque timeout (RISE-0MX61YAUI0054N7M).
 */
const REVEAL_COMPLETION_DEADLINE_MS = 20_000;

describe('TheRisingScene smoke', () => {
  let game: Phaser.Game | null = null;

  afterEach(() => {
    destroyPhaserGame(game);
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

    // The scene preloads the shared deck plus all 132 portrait assets, so
    // allow generous headroom under headless CI load.
    await waitForSceneBounded(game, THERISING_SCENE_KEY, 90_000);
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

  /**
   * Parent AC1/AC4 — the renderer owns the full-screen arena backdrop: a
   * black stage with the two-tone border, sized to the live viewport, hidden
   * until the animator reveals it, and textured (never __MISSING).
   */
  it('creates the full-screen arena backdrop container, hidden and textured', async () => {
    const scene = await bootScene();

    const backdrop = scene.boardRenderer.arenaBackdrop;
    expect(backdrop).toBeTruthy();
    // Hidden by default: the tableau plays normally until the stage reveals.
    expect(backdrop.visible).toBe(false);
    // Above the tableau (the face-off panel / discard flight), below the rows.
    expect(backdrop.depth).toBeGreaterThan(22);
    expect(backdrop.depth).toBeLessThan(RISING_ARENA_ROW_DEPTH);
    // Covers the live viewport (origin at 0,0, stretched to the viewport).
    const image = backdrop.list[0] as Phaser.GameObjects.Image;
    expect(image).toBeTruthy();
    expect(image.displayWidth).toBe(scene.risingLayout.viewport.width);
    expect(image.displayHeight).toBe(scene.risingLayout.viewport.height);
    expect(image.texture.key).toBe(RISING_ARENA_BACKDROP_KEY);
    expect(image.texture.key).not.toBe('__MISSING');
  });

  /**
   * Parent AC1 — revealing the arena shows the backdrop and fades it in over
   * the reveal fade duration, so the stage appears beneath the lifted cards.
   */
  it('reveals the arena backdrop on demand, fading it in over the named duration', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const backdrop = renderer.arenaBackdrop;

    expect(backdrop.visible).toBe(false);
    const revealCompleted = new Promise<void>((resolve) => {
      renderer.revealArenaBackdrop(() => resolve());
    });

    // The reveal makes the stage visible and starts it at full transparency.
    expect(backdrop.visible).toBe(true);
    expect(backdrop.alpha).toBeLessThanOrEqual(0.51);

    // The fade is complete when the tween says so, never when a fixed sleep has
    // elapsed: a starved render loop advances the tween late, and timing it by
    // wall clock used to turn a healthy tree into a red suite (and a blocking
    // triage item). The bounded wait still fails a stuck tween, naming how far
    // the fade got (RISE-0MX61YAUI0054N7M).
    await waitForBounded(revealCompleted, {
      timeoutMs: REVEAL_COMPLETION_DEADLINE_MS,
      label: 'arena backdrop reveal fade',
      describeState: () => `backdrop.alpha=${backdrop.alpha.toFixed(4)}`,
    });
    expect(backdrop.alpha).toBeGreaterThanOrEqual(0.99);
  });

  it('renders the draw deck as a pile and the hand through the shared HandView', async () => {
    const scene = await bootScene();

    // The Spirit Row market is retired: the draw deck is a pile and the hand
    // holds the starting hand of three plus the session-boundary auto-draw's
    // card (RISE-0MXN5P9N400284LC). The draw is gated behind the async
    // checkpoint check (RISE-0MY63OT830083SLM), so it lands after boot.
    await waitForCondition(() => scene.risingState.hand.length === 4, {
      label: 'the deferred session-boundary auto-draw',
      timeoutMs: 40_000,
    });
    expect(scene.risingState.hand).toHaveLength(4);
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

  it('paints the player draw deck with the green game back, not the missing-art placeholder', async () => {
    // End-to-end: boot the real scene so the preload/create lifecycle runs.
    const scene = await bootScene();

    // The game-specific back textures are registered during preload (or the
    // scene's fallback generates them), at the rising card size the piles
    // expect.
    expect(scene.textures.exists(RISING_PLAYER_BACK_KEY)).toBe(true);
    expect(scene.textures.exists(RISING_ADVERSARY_BACK_KEY)).toBe(true);
    const backFrame = scene.textures.get(RISING_PLAYER_BACK_KEY).get();
    expect(backFrame.width).toBe(RISING_CARD_W);
    expect(backFrame.height).toBe(RISING_CARD_H);

    const sprite = scene.boardRenderer.drawDeckPile.getSprite();
    expect(sprite.texture.key).toBe(RISING_PLAYER_BACK_KEY);
    expect(sprite.texture.key).not.toBe('card_back');
    expect(sprite.texture.key).not.toBe('__MISSING');
  });

  it('tracks the live drawDeck in a bare-numeral count label and keeps the ghosted back when empty', async () => {
    const scene = await bootScene();
    const pile = scene.boardRenderer.drawDeckPile;

    // The fresh session's pile count matches the live state, as a bare
    // numeral (the "Draw Deck" prefix is gone, AC4).
    expect(pile.getCountText().text).toBe(String(scene.risingState.drawDeck.length));

    // A non-empty pile shows the card back at full opacity.
    const fullState: RisingState = createInitialState({ seed: 'smoke-draw-deck' });
    scene.risingState = fullState;
    scene.boardRenderer.setState(fullState);
    scene.boardRenderer.refreshAll();

    expect(fullState.drawDeck.length).toBeGreaterThan(0);
    expect(pile.getCountText().text).toBe(String(fullState.drawDeck.length));
    expect(pile.getSprite().texture.key).toBe(RISING_PLAYER_BACK_KEY);
    expect(pile.getSprite().alpha).toBe(1);

    // An empty pile keeps the same back, ghosted, so it stays interactive.
    const emptyState: RisingState = { ...fullState, drawDeck: [] };
    scene.risingState = emptyState;
    scene.boardRenderer.setState(emptyState);
    scene.boardRenderer.refreshAll();

    expect(pile.getCountText().text).toBe('0');
    expect(pile.getSprite().texture.key).toBe(RISING_PLAYER_BACK_KEY);
    expect(pile.getSprite().alpha).toBe(0.3);
    expect(pile.getSprite().visible).toBe(true);
  });

  /**
   * RISE-0MVHAMUKD004NWQY AC2 — a second visible adversary pile renders at
   * the left edge, level with the adversary hand, in the same column as the
   * player deck, with its own orange back and live bare-numeral count.
   */
  it('renders a visible adversary deck pile with the orange back and its live bare-numeral count', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const pile = renderer.adversaryDeckPile;

    expect(pile).toBeTruthy();
    expect(pile.getSprite().texture.key).toBe(RISING_ADVERSARY_BACK_KEY);
    expect(pile.getCountText().text).toBe(String(scene.risingState.adversaryDeck.length));

    // Geometry: same column as the player deck, level with the adversary hand.
    const layout = renderer.getLayout();
    expect(Math.abs(layout.adversaryDeck.center.x - layout.drawDeck.center.x)).toBeLessThanOrEqual(2);
    expect(
      Math.abs(layout.adversaryDeck.center.y - layout.adversaryHand.center.y),
    ).toBeLessThanOrEqual(2);
    // Each pile paints at its resolved deck anchor.
    expect(pile.getSprite().x).toBeCloseTo(layout.adversaryDeck.center.x, 5);
    expect(pile.getSprite().y).toBeCloseTo(layout.adversaryDeck.center.y, 5);
    expect(renderer.drawDeckPile.getSprite().x).toBeCloseTo(layout.drawDeck.center.x, 5);
    expect(renderer.drawDeckPile.getSprite().y).toBeCloseTo(layout.drawDeck.center.y, 5);

    // Gone-empty would keep the orange back, ghosted (deck-out is a visible
    // auto-loss condition).
    const emptyState: RisingState = { ...scene.risingState, adversaryDeck: [] };
    scene.risingState = emptyState;
    renderer.setState(emptyState);
    renderer.refreshAll();
    expect(pile.getCountText().text).toBe('0');
    expect(pile.getSprite().texture.key).toBe(RISING_ADVERSARY_BACK_KEY);
    expect(pile.getSprite().alpha).toBe(0.3);
  });

  /**
   * RISE-0MVHAMUKD004NWQY AC4 — the four band captions ("Draw Deck",
   * "Adversary Hand", "Shared Board", "Your Hand") are removed entirely;
   * deck counts remain as bare numerals.
   */
  it('removes the four band captions entirely — no caption text on screen', async () => {
    const scene = await bootScene();

    const captionTexts = new Set(['Draw Deck', 'Adversary Hand', 'Shared Board', 'Your Hand']);
    const seen: string[] = [];
    scene.children.list.forEach((child) => {
      if (child instanceof Phaser.GameObjects.Text) seen.push(child.text);
    });

    for (const text of seen) {
      expect(captionTexts.has(text), `unexpected caption text: ${text}`).toBe(false);
    }
    // Neither pile keeps a prefixed count label.
    expect(scene.boardRenderer.drawDeckPile.getCountText().text).not.toMatch(/^Draw Deck/);
    expect(
      scene.boardRenderer.adversaryDeckPile.getCountText().text,
    ).not.toMatch(/^Adversary Deck/);

    // The four band-label display objects are gone from the renderer surface.
    const renderer = scene.boardRenderer as unknown as {
      drawLabel?: unknown;
      adversaryHandLabel?: unknown;
      boardLabel?: unknown;
      handLabel?: unknown;
    };
    expect(renderer.drawLabel).toBeUndefined();
    expect(renderer.adversaryHandLabel).toBeUndefined();
    expect(renderer.boardLabel).toBeUndefined();
    expect(renderer.handLabel).toBeUndefined();
  });

  it('shows a visible HUD with both victory-point totals — no Memory/Insight bands', async () => {
    const scene = await bootScene();

    expect(scene.boardRenderer.playerVpText.visible).toBe(true);
    expect(scene.boardRenderer.adversaryVpText.visible).toBe(true);

    expect(scene.boardRenderer.playerVpText.text).toContain('Player VP');
    expect(scene.boardRenderer.adversaryVpText.text).toContain('Adversary VP');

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
      player: [],
      adversary:
        index === 0
          ? [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }]
          : index === 2
            ? [{ adversaryId: 'henry-ii', eraId: 'norman-lordship' }]
            : [],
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

  /**
   * RISE-0MVCFSM9B0019M8L AC1 — the adversary's hand is hidden information:
   * by default every slot renders a card back and no face text (name /
   * strength / dates / summary) is painted. RISE-0MVLFH6R6005P4AP AC1 — that
   * back is the adversary deck's own orange back, not the shared `card_back`,
   * so a card looks the same in the hand as on the deck it came from.
   */
  it('renders the adversary hand face-down by default — card backs, no face text', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const hand = scene.risingState.adversaryHand;
    expect(hand.length).toBeGreaterThan(0);

    expect(renderer.adversaryFacesHidden).toBe(true);
    const cards = renderer.adversaryHandView.getCards() as unknown as { id: string }[];
    const sprites = renderer.adversaryHandView.getSprites() as Phaser.GameObjects.Container[];
    expect(sprites).toHaveLength(cards.length);

    cards.forEach((card, index) => {
      const sprite = sprites[index];
      expect(sprite.name).toBe(`adversary-${card.id}`);
      const back = sprite.getByName(`adversary-card-back-${card.id}`) as
        | Phaser.GameObjects.Image
        | null;
      expect(back).toBeTruthy();
      expect(back!.texture.key).toBe(RISING_ADVERSARY_BACK_KEY);
      expect(back!.texture.key).not.toBe('card_back');
      expect(back!.texture.key).not.toBe('__MISSING');
      // No adversary face text may leak onto the back.
      const texts = sprite.list.filter(
        (child): child is Phaser.GameObjects.Text =>
          child instanceof Phaser.GameObjects.Text,
      );
      expect(texts).toEqual([]);
    });
  });

  /**
   * RISE-0MVLFH6R6005P4AP AC2 — the player's face-down deal overlay paints the
   * green player deck back (not the shared blue `card_back`), and
   * {@link TheRisingRenderer.showSpiritFace} still removes it at the flip
   * midpoint.
   */
  it('paints the player deal overlay with the green player back and clears it on the flip', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;
    const spiritId = (renderer.handView.getCards() as unknown as { id: string }[])[0].id;
    const container = (renderer.handView.getSprites() as Phaser.GameObjects.Container[])[0];
    expect(container).toBeTruthy();

    renderer.showSpiritCardBack(container, spiritId);
    // Idempotent: a second call must not stack a second overlay.
    renderer.showSpiritCardBack(container, spiritId);
    const overlays = container.list.filter(
      (child) => child.name === `card-back-overlay-${spiritId}`,
    ) as Phaser.GameObjects.Image[];
    expect(overlays).toHaveLength(1);
    expect(overlays[0].texture.key).toBe(RISING_PLAYER_BACK_KEY);
    expect(overlays[0].texture.key).not.toBe('card_back');
    expect(overlays[0].texture.key).not.toBe('__MISSING');

    // The flip-midpoint swap removes the overlay, leaving the face behind.
    renderer.showSpiritFace(container, spiritId);
    expect(container.getByName(`card-back-overlay-${spiritId}`)).toBeNull();
  });

  /**
   * RISE-0MVCFSM9B0019M8L AC2 — board placements keep their full face even
   * while the hand is hidden, and the dev toggle flips the hand to face-up and
   * back instantly without touching board or HUD presentation.
   */
  it('reveals the adversary hand via the renderer and never hides board placements', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    const board = Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => ({
      player: [],
      adversary:
        index === 0 ? [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] : [],
    }));
    const state: RisingState = {
      ...createInitialState({ seed: 'smoke-reveal-hand' }),
      board,
    };
    scene.risingState = state;
    renderer.setState(state);
    renderer.refreshAll();

    const adversaryId = (renderer.adversaryHandView.getCards() as unknown as { id: string }[])[0]
      .id;
    expect(adversaryId).toBeTruthy();
    const hiddenSprites = renderer.adversaryHandView.getSprites() as Phaser.GameObjects.Container[];
    expect(hiddenSprites[0].getByName(`adversary-card-back-${adversaryId}`)).toBeTruthy();

    // Board placements stay revealed even while the hand is face-down.
    const boardFace = renderer.findBoardCard('adversary', 0) as Phaser.GameObjects.Container;
    expect(boardFace.getByName('card-name-strongbow')).toBeTruthy();

    // Flip to face-up: the hand shows the full face, the board stays revealed.
    renderer.setAdversaryFacesHidden(false);
    expect(renderer.adversaryFacesHidden).toBe(false);
    const revealedSprites = renderer.adversaryHandView.getSprites() as Phaser.GameObjects.Container[];
    const revealed = revealedSprites[0];
    expect(revealed.getByName(`adversary-card-back-${adversaryId}`)).toBeNull();
    expect(revealed.getByName(`card-name-${adversaryId}`)).toBeTruthy();
    expect(revealed.getByName(`card-dates-${adversaryId}`)).toBeTruthy();
    // The description band moved to the card tooltip (RISE-0MVN2CN56000P3BO):
    // the face must NOT paint a summary text object any more.
    expect(revealed.getByName(`card-summary-${adversaryId}`)).toBeNull();
    expect(revealed.getByName(`strength-badge-group-${adversaryId}`)).toBeTruthy();

    const boardAfter = renderer.findBoardCard('adversary', 0) as Phaser.GameObjects.Container;
    expect(boardAfter.getByName('card-name-strongbow')).toBeTruthy();

    // Flip back to face-down; the hand returns to card backs instantly.
    renderer.setAdversaryFacesHidden(true);
    expect(renderer.adversaryFacesHidden).toBe(true);
    const hiddenAgain = renderer.adversaryHandView.getSprites() as Phaser.GameObjects.Container[];
    expect(hiddenAgain[0].getByName(`adversary-card-back-${adversaryId}`)).toBeTruthy();
  });

  /**
   * RISE-0MVCFSM9B0019M8L AC4 — the reveal state is session-only: a fresh
   * renderer (a fresh session) always starts face-down and the session-scoped
   * tool state resets to hidden.
   */
  it('starts every fresh session face-down and resets the session-scoped reveal state', async () => {
    const scene = await bootScene();
    const renderer = scene.boardRenderer;

    renderer.setAdversaryFacesHidden(false);
    expect(renderer.adversaryFacesHidden).toBe(false);
    expect(resetRevealAdversaryHandToolState).toBeTypeOf('function');

    // A fresh session rebuilds the renderer: it must default to face-down.
    resetRevealAdversaryHandToolState();
    const fresh = new TheRisingRenderer(scene, scene.risingState, scene.risingLayout);
    expect(fresh.adversaryFacesHidden).toBe(true);
    const freshCards = fresh.adversaryHandView.getCards() as unknown as { id: string }[];
    const freshSprites = fresh.adversaryHandView.getSprites() as Phaser.GameObjects.Container[];
    expect(freshCards.length).toBeGreaterThan(0);
    expect(freshSprites[0].getByName(`adversary-card-back-${freshCards[0].id}`)).toBeTruthy();
    fresh.destroy();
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

  /**
   * RISE-0MVFWZ2E60074QJ6 — the shared card face carries a portrait region and
   * a named strength badge, and no `Strength N` text line remains.
   */
  it('renders the portrait region and the top-left strength badge on a spirit face — no Strength text line', async () => {
    const scene = await bootScene();

    const spiritId = scene.risingState.hand[0];
    expect(spiritId).toBeTruthy();
    const face = scene.boardRenderer.handView
      .getSprites()
      .find((sprite) => sprite.name === `hand-spirit-${spiritId}`) as
      | Phaser.GameObjects.Container
      | undefined;
    expect(face).toBeTruthy();

    // Portrait region shows this card's own preloaded texture (or its
    // asset-less fallback), never Phaser's missing-texture marker.
    const portrait = face!.getByName(`card-portrait-${spiritId}`) as
      | (Phaser.GameObjects.GameObject & { texture?: Phaser.Textures.Texture })
      | null;
    expect(portrait).toBeTruthy();
    expect(portrait!.visible).toBe(true);
    const spiritKey = portraitTextureKey(spiritId, 'spirit');
    expect(scene.textures.exists(spiritKey)).toBe(true);
    expect(portrait!.texture?.key).toBe(spiritKey);
    expect(portrait!.texture?.key).not.toBe('__MISSING');

    // Strength is a named circular badge with a numeral, not a text line.
    const badgeGroup = face!.getByName(`strength-badge-group-${spiritId}`) as
      | Phaser.GameObjects.Container
      | null;
    expect(badgeGroup).toBeTruthy();
    const badge = badgeGroup!.getByName(`strength-badge-${spiritId}`) as
      | Phaser.GameObjects.Arc
      | null;
    const numeral = badgeGroup!.getByName(`strength-badge-numeral-${spiritId}`) as
      | Phaser.GameObjects.Text
      | null;
    expect(badge).toBeTruthy();
    expect(numeral).toBeTruthy();
    expect(numeral!.text).toMatch(/^[123]$/);

    // Every text object on the face — no lingering `Strength N` line.
    const texts = face!.list.filter(
      (child): child is Phaser.GameObjects.Text => child instanceof Phaser.GameObjects.Text,
    );
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      expect(text.text).not.toMatch(/^Strength\s+[123]$/);
    }
  });

  it('renders the same badge geometry and no Strength text line on an adversary face', async () => {
    const scene = await bootScene();

    const board = Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => ({
      player: [],
      adversary:
        index === 0 ? [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] : [],
    }));
    const state: RisingState = {
      ...createInitialState({ seed: 'smoke-badge-adversary' }),
      board,
    };
    scene.risingState = state;
    scene.boardRenderer.setState(state);
    scene.boardRenderer.refreshAll();

    const face = scene.boardRenderer.findBoardCard('adversary', 0) as
      | Phaser.GameObjects.Container
      | undefined;
    expect(face).toBeTruthy();

    const portrait = face!.getByName('card-portrait-strongbow') as
      | (Phaser.GameObjects.GameObject & { texture?: Phaser.Textures.Texture })
      | null;
    expect(portrait).toBeTruthy();
    const adversaryKey = portraitTextureKey('strongbow', 'adversary');
    expect(scene.textures.exists(adversaryKey)).toBe(true);
    expect(portrait!.texture?.key).toBe(adversaryKey);
    expect(portrait!.texture?.key).not.toBe('__MISSING');

    const badgeGroup = face!.getByName('strength-badge-group-strongbow') as
      | Phaser.GameObjects.Container
      | null;
    expect(badgeGroup).toBeTruthy();
    const numeral = badgeGroup!.getByName('strength-badge-numeral-strongbow') as
      | Phaser.GameObjects.Text
      | null;
    // Strongbow's authored strength is 2 (src/data/adversaries.json).
    expect(numeral?.text).toBe('2');

    const texts = face!.list.filter(
      (child): child is Phaser.GameObjects.Text => child instanceof Phaser.GameObjects.Text,
    );
    for (const text of texts) {
      expect(text.text).not.toMatch(/^Strength\s+[123]$/);
    }
  });

  /**
   * RISE-0MVLKANYR001KJF8 AC1 — estimated birth years render circa-marked on
   * both card faces. Finghin Mac Carthaigh (spirit) and John FitzGerald
   * (adversary) both carry the estimated-birth label `c. 1211–1261`; the face
   * prints the figure's `dateRange.label` verbatim, so the circa marker the
   * content carries is exactly what the player sees on either side of a slot.
   */
  it('renders the circa-marked date label on both a spirit face and an adversary face', async () => {
    const scene = await bootScene();

    const spiritId = 'finghin-mac-carthaigh';
    const adversaryId = 'john-fitzgerald-desmond';
    const spirit = ROSTER.spirits.find((figure) => figure.id === spiritId);
    const adversary = ADVERSARIES.find((figure) => figure.id === adversaryId);
    expect(spirit?.dateRange.label).toBe('c. 1211–1261');
    expect(adversary?.dateRange.label).toBe('c. 1211–1261');

    const state: RisingState = {
      ...createInitialState({ seed: 'smoke-circa-dates' }),
      hand: [spiritId],
      board: Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => ({
        player: [],
        adversary: index === 0 ? [{ adversaryId, eraId: adversary!.eraId }] : [],
      })),
    };
    scene.risingState = state;
    scene.boardRenderer.setState(state);
    scene.boardRenderer.refreshAll();

    // The spirit face in the player's hand shows the circa label verbatim.
    const spiritFace = scene.boardRenderer.handView
      .getSprites()
      .find((sprite) => sprite.name === `hand-spirit-${spiritId}`) as
      | Phaser.GameObjects.Container
      | undefined;
    expect(spiritFace).toBeTruthy();
    const spiritDates = spiritFace!.getByName(`card-dates-${spiritId}`) as
      | Phaser.GameObjects.Text
      | null;
    expect(spiritDates).toBeTruthy();
    expect(spiritDates!.text).toBe('c. 1211–1261');
    expect(spiritDates!.text.startsWith('c. ')).toBe(true);

    // The adversary face on the board shows the same circa label.
    const adversaryFace = scene.boardRenderer.findBoardCard('adversary', 0) as
      | Phaser.GameObjects.Container
      | undefined;
    expect(adversaryFace).toBeTruthy();
    const adversaryDates = adversaryFace!.getByName(`card-dates-${adversaryId}`) as
      | Phaser.GameObjects.Text
      | null;
    expect(adversaryDates).toBeTruthy();
    expect(adversaryDates!.text).toBe('c. 1211–1261');
    expect(adversaryDates!.text.startsWith('c. ')).toBe(true);
  });

  it('guards an asset-less run by generating a placeholder for any missing portrait texture', async () => {
    const scene = await bootScene();

    // All manifest portrait textures are loaded by the real preload.
    expect(ensurePortraitTextureFallbacks(scene)).toEqual([]);

    // Simulate a distribution that omitted one portrait: remove its texture
    // and re-run the guard. It must recreate a real texture (never `__MISSING`).
    const key = portraitTextureKey('oliver-cromwell', 'adversary');
    scene.textures.remove(key);
    expect(scene.textures.exists(key)).toBe(false);

    const created = ensurePortraitTextureFallbacks(scene);
    expect(created).toContain(key);
    expect(scene.textures.exists(key)).toBe(true);
    expect(scene.textures.get(key).key).not.toBe('__MISSING');
  });

  /**
   * RISE-0MVFXTLVA0085W9Q AC6 — visual verification at card size.
   *
   * The face's rendered content must stay entirely inside the enlarged card
   * bounds (no clipped pixels) and the portrait must be displayed at the
   * canonical 140:190 ratio (within 1%), i.e. never distorted.
   */
  it('keeps every rendered face element inside the enlarged card with an undistorted portrait', async () => {
    const scene = await bootScene();

    // A spirit face from the opening hand.
    const spiritId = scene.risingState.hand[0];
    const spiritFace = scene.boardRenderer.handView
      .getSprites()
      .find((sprite) => sprite.name === `hand-spirit-${spiritId}`) as
      | Phaser.GameObjects.Container
      | undefined;
    expect(spiritFace).toBeTruthy();
    assertFaceWithinCard(spiritFace!);
    assertPortraitAspect(spiritFace!, spiritId, 'spirit');

    // An adversary face on the board.
    const board = Array.from({ length: BOARD_SLOT_COUNT }, (_, index) => ({
      player: [],
      adversary:
        index === 0 ? [{ adversaryId: 'strongbow', eraId: 'norman-lordship' }] : [],
    }));
    const state: RisingState = {
      ...createInitialState({ seed: 'smoke-legibility' }),
      board,
    };
    scene.risingState = state;
    scene.boardRenderer.setState(state);
    scene.boardRenderer.refreshAll();

    const adversaryFace = scene.boardRenderer.findBoardCard('adversary', 0) as
      | Phaser.GameObjects.Container
      | undefined;
    expect(adversaryFace).toBeTruthy();
    assertFaceWithinCard(adversaryFace!);
    assertPortraitAspect(adversaryFace!, 'strongbow', 'adversary');
  });

  /**
   * RISE-0MVHAIMRX009TANS AC2 — the enlarged cards still fit the canonical
   * 1280×720 screen. A full board (both sides in all five slots) and a
   * full-capacity hand on each side are rendered, then every card is measured:
   * it stays inside the viewport, clears the HUD band, and the three card rows
   * never overlap one another.
   */
  it('keeps every enlarged card row inside the viewport, clear of the HUD and of one another', async () => {
    const scene = await bootScene();
    const spirits = ROSTER.spirits.slice(0, BOARD_SLOT_COUNT + HAND_CAP);
    const adversaries = ADVERSARIES.slice(0, BOARD_SLOT_COUNT + HAND_CAP);
    const board = spirits.slice(0, BOARD_SLOT_COUNT).map((spirit, index) => ({
      player: [{ spiritId: spirit.id, eraId: spirit.eraId, year: spirit.dateRange.from }],
      adversary: [{ adversaryId: adversaries[index].id, eraId: adversaries[index].eraId }],
    }));
    const state: RisingState = {
      ...createInitialState({ seed: 'smoke-row-fit' }),
      board,
      hand: spirits.slice(BOARD_SLOT_COUNT).map((spirit) => spirit.id),
      adversaryHand: adversaries.slice(BOARD_SLOT_COUNT).map((adversary) => adversary.id),
    };
    scene.risingState = state;
    scene.boardRenderer.setState(state);
    scene.boardRenderer.refreshAll();

    const viewportSize = { width: scene.scale.width, height: scene.scale.height };
    const viewport = new Phaser.Geom.Rectangle(0, 0, viewportSize.width, viewportSize.height);
    const hud = resolveZoneBounds('hud', viewportSize);
    const hudBottom = (hud.y ?? 0) + (hud.height ?? 0);

    const rows: ReadonlyArray<{
      name: string;
      sprites: Phaser.GameObjects.Container[];
    }> = [
      {
        name: 'adversary hand',
        sprites: scene.boardRenderer.adversaryHandView.getSprites() as Phaser.GameObjects.Container[],
      },
      {
        name: 'shared board',
        sprites: [
          ...Array.from({ length: BOARD_SLOT_COUNT }, (_, index) =>
            scene.boardRenderer.findBoardCard('player', index),
          ),
          ...Array.from({ length: BOARD_SLOT_COUNT }, (_, index) =>
            scene.boardRenderer.findBoardCard('adversary', index),
          ),
        ].filter((sprite): sprite is Phaser.GameObjects.Container => sprite !== undefined),
      },
      {
        name: 'player hand',
        sprites: scene.boardRenderer.handView.getSprites() as Phaser.GameObjects.Container[],
      },
    ];

    const extents: Array<{ name: string; top: number; bottom: number }> = [];
    for (const row of rows) {
      expect(row.sprites.length, `${row.name} cards`).toBeGreaterThan(0);
      let top = Number.POSITIVE_INFINITY;
      let bottom = Number.NEGATIVE_INFINITY;
      for (const sprite of row.sprites) {
        const bounds = sprite.getBounds();
        // The card really is the enlarged face, not a stale 96×130 sprite.
        expect(bounds.width, `${row.name} card width`).toBeGreaterThanOrEqual(128);
        expect(bounds.height, `${row.name} card height`).toBeGreaterThanOrEqual(158);
        expect(bounds.left, `${row.name} card clipped left`).toBeGreaterThanOrEqual(viewport.left);
        expect(bounds.right, `${row.name} card clipped right`).toBeLessThanOrEqual(
          viewport.right,
        );
        expect(bounds.top, `${row.name} card overlaps the HUD`).toBeGreaterThanOrEqual(hudBottom);
        expect(bounds.bottom, `${row.name} card clipped bottom`).toBeLessThanOrEqual(
          viewport.bottom,
        );
        top = Math.min(top, bounds.top);
        bottom = Math.max(bottom, bounds.bottom);
      }
      extents.push({ name: row.name, top, bottom });
    }

    for (let index = 1; index < extents.length; index += 1) {
      expect(
        extents[index].top,
        `${extents[index - 1].name} must not overlap ${extents[index].name}`,
      ).toBeGreaterThanOrEqual(extents[index - 1].bottom);
    }
  });

  it('paints the rules copy into the in-game help panel — ordered placement and discard', async () => {
    const scene = await bootScene();

    // The help panel is built from `src/help-content.json` at scene create.
    // Collect the text it actually rendered (the panel has no content getter)
    // so this asserts the copy reaches the screen, not the JSON source.
    type TextNode = { text?: unknown; list?: TextNode[] };
    const collectText = (node: TextNode, out: string[]): string[] => {
      if (typeof node.text === 'string') out.push(node.text);
      for (const child of node.list ?? []) collectText(child, out);
      return out;
    };
    const panel = (
      scene as unknown as { helpPanel?: { getSceneChildren(): TextNode[] } }
    ).helpPanel;
    expect(panel).toBeTruthy();
    const rendered = panel!
      .getSceneChildren()
      .flatMap((child) => collectText(child, []))
      .join('\n');

    // Ordered placement is stated, including the highlight behaviour...
    expect(rendered).toContain('non-decreasing order left to right');
    expect(rendered).toMatch(/not highlighted/i);
    // ...and the discard escape hatch is stated.
    expect(rendered).toMatch(/discard pile/i);
    expect(rendered).toMatch(/consumes your turn/i);
    expect(rendered).not.toMatch(/placement is free/i);
    // ...and the contemporary-only contest rule reaches the panel too, with
    // the adversary's win-first restraint (RISE-0MVLKANYR001KJF8).
    expect(rendered).toMatch(/contemporar/i);
    expect(rendered).toMatch(/could never have met/i);
    expect(rendered).toMatch(/boundary year/i);
  });
});

/** Collect the leaf display objects of a card-face container (recursing into groups). */
function leafObjects(
  container: Phaser.GameObjects.Container,
): Phaser.GameObjects.GameObject[] {
  const out: Phaser.GameObjects.GameObject[] = [];
  for (const child of container.list) {
    if (child instanceof Phaser.GameObjects.Container) {
      out.push(...leafObjects(child));
    } else {
      out.push(child);
    }
  }
  return out;
}

/** Assert every rendered leaf of a face stays inside its card-sized bounds. */
function assertFaceWithinCard(face: Phaser.GameObjects.Container): void {
  const card = new Phaser.Geom.Rectangle(
    face.x - RISING_CARD_W / 2,
    face.y - RISING_CARD_H / 2,
    RISING_CARD_W,
    RISING_CARD_H,
  );
  // Allow a 1.5 px tolerance for anti-aliased glyph edges on the border.
  const tolerance = 1.5;
  for (const leaf of leafObjects(face)) {
    const bounds = (
      leaf as Phaser.GameObjects.GameObject & { getBounds?: () => Phaser.Geom.Rectangle }
    ).getBounds?.();
    if (!bounds) continue;
    const label = `${leaf.type}:${leaf.name}`;
    expect(bounds.left, `${label} clipped left`).toBeGreaterThanOrEqual(card.left - tolerance);
    expect(bounds.top, `${label} clipped top`).toBeGreaterThanOrEqual(card.top - tolerance);
    expect(bounds.right, `${label} clipped right`).toBeLessThanOrEqual(card.right + tolerance);
    expect(bounds.bottom, `${label} clipped bottom`).toBeLessThanOrEqual(card.bottom + tolerance);
  }
}

/** Assert a face's portrait is displayed at the canonical 140:190 ratio (1% tolerance). */
function assertPortraitAspect(
  face: Phaser.GameObjects.Container,
  cardId: string,
  side: 'spirit' | 'adversary',
): void {
  const portrait = face.getByName(`card-portrait-${cardId}`) as
    | (Phaser.GameObjects.GameObject & {
        displayWidth?: number;
        displayHeight?: number;
        texture?: Phaser.Textures.Texture;
      })
    | null;
  expect(portrait).toBeTruthy();
  expect(portrait!.displayWidth).toBeGreaterThan(0);
  expect(portrait!.displayHeight).toBeGreaterThan(0);
  const ratio = portrait!.displayWidth! / portrait!.displayHeight!;
  expect(Math.abs(ratio - 140 / 190) / (140 / 190)).toBeLessThanOrEqual(0.01);
  // The face really is the expected side's art (guard against a shared key).
  expect(portrait!.texture?.key).toBe(portraitTextureKey(cardId, side));
}
