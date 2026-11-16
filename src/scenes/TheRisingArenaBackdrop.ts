/**
 * 1916: The Rising — the full-screen arena backdrop asset.
 *
 * Every face-off resolution is presented on a full-screen arena (parent AC1):
 * a black stage with a two-tone border — top half Irish-tricolour orange
 * (adversary side), bottom half Irish-tricolour green (player side). The
 * backdrop is a committed SVG (`assets/games/the-rising/arena-backdrop.svg`)
 * rasterised at the canonical viewport, and `TheRisingRenderer` stretches it
 * to the live viewport so the frame scales with the screen.
 *
 * - {@link preloadRisingArenaBackdrop} registers the SVG under
 *   {@link RISING_ARENA_BACKDROP_KEY} during the scene preload.
 * - {@link ensureRisingArenaBackdrop} generates a **deterministic** texture —
 *   the same black field and two-tone border, drawn once — for a headless or
 *   asset-less run, so a pile-less test harness still paints the stage rather
 *   than Phaser's `__MISSING`.
 *
 * The asset is presentation only (parent Q1: A): no rule, balance, transcript,
 * save/load or end-condition change reads it.
 *
 * @module src/scenes/TheRisingArenaBackdrop
 */

import type Phaser from 'phaser';
import { THE_RISING_VIEWPORT } from './TheRisingLayoutAdapter';
import {
  RISING_ARENA_BACKDROP_FILL,
  RISING_ARENA_BACKDROP_KEY,
  RISING_ARENA_BORDER_BOTTOM_COLOUR,
  RISING_ARENA_BORDER_TOP_COLOUR,
  RISING_ARENA_BORDER_WIDTH,
} from './TheRisingConstants';

/**
 * Public-root-relative path of the committed arena backdrop SVG.
 *
 * The game's artwork lives under its asset root (`assets/games/the-rising/`),
 * like the deck backs and the portraits; the scene supplies its Vite base URL
 * so the same path works in dev, in the Pages sub-path and under Electron's
 * relative base.
 */
export const RISING_ARENA_BACKDROP_ASSET = 'assets/games/the-rising/arena-backdrop.svg';

/**
 * Resolve the backdrop's loader URL.
 *
 * @param baseUrl Vite's base URL (must end with `/` for a sub-path build).
 * @returns A loader-ready URL.
 */
export function arenaBackdropUrl(baseUrl: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${base}${RISING_ARENA_BACKDROP_ASSET.replace(/^\/+/, '')}`;
}

/**
 * Load the arena backdrop into the scene's loader.
 *
 * The SVG is rasterised at the canonical viewport size
 * ({@link THE_RISING_VIEWPORT}), so the full-screen image covers the stage at
 * the shipped layout; the renderer then stretches it to the live viewport.
 *
 * @param scene   The scene whose loader should load the asset.
 * @param baseUrl Vite's base URL (defaults to `/`).
 */
export function preloadRisingArenaBackdrop(scene: Phaser.Scene, baseUrl = '/'): void {
  scene.load.svg(RISING_ARENA_BACKDROP_KEY, arenaBackdropUrl(baseUrl), {
    width: THE_RISING_VIEWPORT.width,
    height: THE_RISING_VIEWPORT.height,
  });
}

/**
 * Generate the deterministic fallback arena backdrop texture.
 *
 * A plain black stage (`RISING_ARENA_BACKDROP_FILL`) with the two-tone border
 * painted around its edge: the top half of the frame is the adversary orange
 * (`RISING_ARENA_BORDER_TOP_COLOUR`) and the bottom half is the player green
 * (`RISING_ARENA_BORDER_BOTTOM_COLOUR`), split at the vertical midpoint —
 * exactly what the committed SVG ships, drawn once here so a headless run
 * cannot diverge from a real asset build (parent constraint).
 *
 * @param scene The scene whose TextureManager should host the texture.
 * @returns The texture key it created.
 */
function drawRisingArenaBackdrop(scene: Phaser.Scene, key: string): string {
  const { width, height } = THE_RISING_VIEWPORT;
  const half = Math.floor(height / 2);
  const border = Math.min(RISING_ARENA_BORDER_WIDTH, Math.floor(half / 2));
  const graphics = scene.add.graphics();

  // The black stage.
  graphics.fillStyle(RISING_ARENA_BACKDROP_FILL, 1);
  graphics.fillRect(0, 0, width, height);

  // Top half of the frame: the top edge and the upper half of each side edge.
  graphics.fillStyle(RISING_ARENA_BORDER_TOP_COLOUR, 1);
  graphics.fillRect(0, 0, width, border);
  graphics.fillRect(0, 0, border, half);
  graphics.fillRect(width - border, 0, border, half);

  // Bottom half of the frame: the bottom edge and the lower half of each side.
  graphics.fillStyle(RISING_ARENA_BORDER_BOTTOM_COLOUR, 1);
  graphics.fillRect(0, height - border, width, border);
  graphics.fillRect(0, half, border, height - half);
  graphics.fillRect(width - border, half, border, height - half);

  graphics.generateTexture(key, width, height);
  graphics.destroy();
  return key;
}

/**
 * Generate the arena backdrop texture when the committed asset did not load.
 *
 * A no-op once {@link preloadRisingArenaBackdrop} has loaded the real SVG.
 * Returns the texture key created (or already present), so callers and tests
 * can assert the guard ran.
 *
 * @param scene The scene whose TextureManager should be patched.
 * @returns The backdrop texture key.
 */
export function ensureRisingArenaBackdrop(scene: Phaser.Scene): string {
  if (scene.textures.exists(RISING_ARENA_BACKDROP_KEY)) {
    return RISING_ARENA_BACKDROP_KEY;
  }
  return drawRisingArenaBackdrop(scene, RISING_ARENA_BACKDROP_KEY);
}
