/**
 * 1916: The Rising — game-specific deck-back art.
 *
 * The player and adversary each own a visible draw pile, and the two piles
 * carry **game-specific** backs so the sides are distinguishable at a glance:
 * a green back for the player and an orange back for the adversary
 * (RISE-0MVHAMUKD004NWQY AC2/AC3). The same rule covers every face-down card
 * of that side — the pile, the hidden adversary hand and the player's
 * face-down deal overlay all paint the side's deck back
 * (RISE-0MVLFH6R6005P4AP), resolved through {@link deckBackKey}. The shared,
 * design-selectable `card_back` is left untouched for core UI and other card
 * games, but no hand paints it any more.
 *
 * The artwork is a colour derivative of the shared CC0 `card_back.svg`
 * (`public/assets/cards/card_back.svg`) with only its blue field recoloured, so
 * it stays CC0 and is attributed in `public/assets/CREDITS.md`.
 *
 * - {@link deckBackKey} is the single side→back rule shared by the piles,
 *   the hidden adversary hand and the player's deal overlay.
 * - {@link preloadDeckBackAssets} loads both SVGs during the scene preload
 *   under the keys the renderer reads back.
 * - {@link ensureDeckBackFallbacks} runs at create time and generates a
 *   colour-matched placeholder for any key that did not load (a headless/test
 *   harness, or a distribution that omits the artwork), so a pile never paints
 *   Phaser's `__MISSING` texture — mirroring the shared card-art guard.
 *
 * @module src/scenes/TheRisingDeckAssets
 */

import type Phaser from 'phaser';
import { RISING_CARD_H, RISING_CARD_W } from './TheRisingConstants';

/** The side a deck belongs to (the two visible draw piles). */
export type RisingDeckSide = 'player' | 'adversary';

/** Texture key of the player's green card back. */
export const RISING_PLAYER_BACK_KEY = 'rising-card-back-player';

/** Texture key of the adversary's orange card back. */
export const RISING_ADVERSARY_BACK_KEY = 'rising-card-back-adversary';

/** Texture keys for both deck backs, keyed by side. */
export const RISING_DECK_BACK_KEYS: Readonly<Record<RisingDeckSide, string>> = {
  player: RISING_PLAYER_BACK_KEY,
  adversary: RISING_ADVERSARY_BACK_KEY,
};

/**
 * Resolve the back a face-down card of `side` paints.
 *
 * One rule for the whole of a side's card backs: the draw pile, the hidden
 * adversary hand and the player's face-down deal overlay all use this helper,
 * so a hand back is by construction the same key as that side's deck back and
 * the two paths cannot drift apart (RISE-0MVLFH6R6005P4AP). It reads the
 * already-exported {@link RISING_DECK_BACK_KEYS} map rather than declaring a
 * second side→key mapping.
 *
 * @param side The side the card belongs to.
 * @returns The texture key of that side's deck back.
 */
export function deckBackKey(side: RisingDeckSide): string {
  return RISING_DECK_BACK_KEYS[side];
}

/**
 * Public-root-relative asset paths for the two backs.
 *
 * The game's artwork lives under its asset root (`assets/games/the-rising/`),
 * like the portraits; the scene supplies its Vite base URL so the same path
 * works in dev, in the Pages sub-path and under Electron's relative base.
 */
export const RISING_DECK_BACK_ASSETS: Readonly<Record<RisingDeckSide, string>> = {
  player: 'assets/games/the-rising/card-back-player.svg',
  adversary: 'assets/games/the-rising/card-back-adversary.svg',
};

/**
 * Back field colours, taken from the game palette: the strength-badge green
 * (`#3f7d4a`) for the player and the amber (`#b07b1e`) for the adversary.
 */
export const RISING_DECK_BACK_COLOURS: Readonly<Record<RisingDeckSide, number>> = {
  player: 0x3f7d4a,
  adversary: 0xb07b1e,
};

/** Lighter rim colour used by the placeholder back (per side). */
const FALLBACK_STROKE_COLOURS: Readonly<Record<RisingDeckSide, number>> = {
  player: 0x6fae7c,
  adversary: 0xd8a34a,
};

/**
 * Resolve a deck back's loader URL.
 *
 * @param side    The deck side.
 * @param baseUrl Vite's base URL (must end with `/` for a sub-path build).
 * @returns A loader-ready URL.
 */
export function deckBackUrl(side: RisingDeckSide, baseUrl: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${base}${RISING_DECK_BACK_ASSETS[side].replace(/^\/+/, '')}`;
}

/**
 * Load both game-specific deck backs into the scene's loader.
 *
 * The SVGs are rasterised at the rising card size, so each pile paints a
 * card-sized back. Keys are the side-qualified keys the renderer reads back.
 *
 * @param scene   The scene whose loader should load the assets.
 * @param baseUrl Vite's base URL (defaults to `/`).
 */
export function preloadDeckBackAssets(scene: Phaser.Scene, baseUrl = '/'): void {
  for (const side of Object.keys(RISING_DECK_BACK_ASSETS) as RisingDeckSide[]) {
    scene.load.svg(RISING_DECK_BACK_KEYS[side], deckBackUrl(side, baseUrl), {
      width: RISING_CARD_W,
      height: RISING_CARD_H,
    });
  }
}

/**
 * Generate a colour-matched placeholder back for a deck texture that did not
 * load.
 *
 * The placeholder is a real Phaser texture (rounded filled rectangle with a
 * lighter rim in the side's palette), so a pile shows its own side colour
 * rather than `__MISSING`.
 */
function drawDeckBackPlaceholder(scene: Phaser.Scene, side: RisingDeckSide, key: string): void {
  const graphics = scene.add.graphics();
  graphics.fillStyle(RISING_DECK_BACK_COLOURS[side], 1);
  graphics.fillRoundedRect(0, 0, RISING_CARD_W, RISING_CARD_H, 8);
  graphics.lineStyle(2, FALLBACK_STROKE_COLOURS[side], 1);
  graphics.strokeRoundedRect(2, 2, RISING_CARD_W - 4, RISING_CARD_H - 4, 6);
  graphics.generateTexture(key, RISING_CARD_W, RISING_CARD_H);
  graphics.destroy();
}

/**
 * Generate placeholder textures for deck-back keys that did not load.
 *
 * A no-op once {@link preloadDeckBackAssets} has loaded the real artwork.
 *
 * @param scene The scene whose TextureManager should be patched.
 * @returns The texture keys it created.
 */
export function ensureDeckBackFallbacks(scene: Phaser.Scene): string[] {
  const created: string[] = [];
  for (const side of Object.keys(RISING_DECK_BACK_KEYS) as RisingDeckSide[]) {
    const key = RISING_DECK_BACK_KEYS[side];
    if (scene.textures.exists(key)) continue;
    drawDeckBackPlaceholder(scene, side, key);
    if (scene.textures.exists(key)) created.push(key);
  }
  return created;
}
