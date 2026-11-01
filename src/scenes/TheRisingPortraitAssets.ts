/**
 * 1916: The Rising — portrait preload and asset-less fallbacks.
 *
 * The portrait manifest (`src/data/portraits.json`) is the source of truth for
 * which artwork each card resolves to. This module turns that data into Phaser
 * textures:
 *
 * - {@link preloadPortraitAssets} loads every manifest-referenced asset during
 *   the scene preload under its per-card texture key
 *   ({@link portraitTextureKey}, e.g. `portrait-spirit-patrick-pearse`).
 * - {@link ensurePortraitTextureFallbacks} runs at create time and generates a
 *   lightweight placeholder texture for any portrait key that did not load
 *   (a headless/test harness, or a distribution that omits the artwork), so the
 *   renderer never resolves Phaser's `__MISSING` texture. Emblem cards get an
 *   era-coloured placeholder with their monogram; sourced-portrait cards get a
 *   neutral slate.
 *
 * The texture-key convention is shared with the renderer, which reads the same
 * keys back in {@link TheRisingRenderer}.
 *
 * @module src/scenes/TheRisingPortraitAssets
 */

import type Phaser from 'phaser';
import { ADVERSARIES, SPIRITS } from '../TheRisingContent';
import {
  PORTRAIT_MANIFEST,
  PORTRAIT_STANDARD,
  portraitAssetPath,
  portraitTextureKey,
  type PortraitManifestEntry,
} from '../TheRisingPortraits';
import { eraCardColours, type EraCardSide } from '../TheRisingEraPalette';
import { emblemInitials } from '../TheRisingEmblem';

/** Neutral placeholder fill for a sourced portrait that could not load. */
const NEUTRAL_FILL = '#2a3242';

/** Neutral placeholder border for a sourced portrait that could not load. */
const NEUTRAL_STROKE = '#4a5570';

/** Gold border used by the era-coloured emblem placeholder. */
const EMBLEM_STROKE = '#d9c07a';

/** Parchment monogram colour used by the emblem placeholder. */
const EMBLEM_INK = '#f2ecd9';

/** Display name + era for a roster card, keyed by `side:id`. */
interface PortraitCardMeta {
  readonly name: string;
  readonly eraId: string;
}

/** Build the (side, id) → name/era lookup used by the emblem placeholder. */
function buildCardMeta(): ReadonlyMap<string, PortraitCardMeta> {
  const meta = new Map<string, PortraitCardMeta>();
  for (const spirit of SPIRITS) {
    meta.set(`spirit:${spirit.id}`, { name: spirit.name, eraId: spirit.eraId });
  }
  for (const adversary of ADVERSARIES) {
    meta.set(`adversary:${adversary.id}`, { name: adversary.name, eraId: adversary.eraId });
  }
  return meta;
}

/** The roster metadata used by the placeholder generator. */
const CARD_META = buildCardMeta();

/**
 * Resolve a manifest entry's public URL for Phaser's loader.
 *
 * The manifest stores paths relative to Vite's public root; the scene supplies
 * its base URL (`import.meta.env.BASE_URL`) so the same entry works in dev, in
 * the production Pages sub-path and under Electron's relative base.
 *
 * @param entry A manifest entry.
 * @param baseUrl Vite's base URL (must end with `/` for a sub-path build).
 * @returns A loader-ready URL.
 */
export function portraitTextureUrl(entry: PortraitManifestEntry, baseUrl: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${base}${entry.asset.replace(/^\/+/, '')}`;
}

/**
 * Load every manifest-referenced portrait asset into the scene's loader.
 *
 * SVG emblems are rasterised at the canonical 140×190 portrait size; PNG
 * portraits are already normalised to that size. Keys are the per-card,
 * side-qualified texture keys the renderer reads back.
 *
 * @param scene The scene whose loader should load the assets.
 * @param baseUrl Vite's base URL (defaults to `/`).
 */
export function preloadPortraitAssets(scene: Phaser.Scene, baseUrl = '/'): void {
  for (const entry of PORTRAIT_MANIFEST.entries) {
    const key = portraitTextureKey(entry.cardId, entry.side);
    const url = portraitTextureUrl(entry, baseUrl);
    if (entry.kind === 'emblem') {
      scene.load.svg(key, url, {
        width: PORTRAIT_STANDARD.width,
        height: PORTRAIT_STANDARD.height,
      });
    } else {
      scene.load.image(key, url);
    }
  }
}

/**
 * Draw a placeholder texture for a portrait key that failed to load.
 *
 * Emblem cards get an era-coloured, monogrammed tile (visually close to the
 * committed emblem); sourced portraits get a neutral slate. The texture is a
 * real Phaser texture, so the renderer shows it instead of `__MISSING`.
 */
function drawPortraitPlaceholder(
  scene: Phaser.Scene,
  key: string,
  entry: PortraitManifestEntry,
): void {
  const texture = scene.textures.createCanvas(
    key,
    PORTRAIT_STANDARD.width,
    PORTRAIT_STANDARD.height,
  );
  if (!texture) return;

  const context = texture.getContext();
  const isEmblem = entry.kind === 'emblem';
  // The placeholder is side-aware: a spirit emblem resolves its era green and
  // an adversary emblem its era orange from the shared era palette
  // (RISE-0MVPX79RN004Y01L), so a failed load still shows the side's colour.
  const meta = isEmblem ? CARD_META.get(`${entry.side}:${entry.cardId}`) : undefined;
  const side: EraCardSide = entry.side;
  const palette = eraCardColours(meta?.eraId, side);
  const colours = isEmblem
    ? { light: palette.light, dark: palette.dark }
    : undefined;

  context.fillStyle = colours ? colours.dark : NEUTRAL_FILL;
  context.fillRect(0, 0, PORTRAIT_STANDARD.width, PORTRAIT_STANDARD.height);

  context.strokeStyle = colours ? EMBLEM_STROKE : NEUTRAL_STROKE;
  context.lineWidth = 4;
  context.strokeRect(3, 3, PORTRAIT_STANDARD.width - 6, PORTRAIT_STANDARD.height - 6);

  if (colours && meta) {
    context.fillStyle = EMBLEM_INK;
    context.font = "bold 44px Georgia, 'Times New Roman', serif";
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(emblemInitials(meta.name), PORTRAIT_STANDARD.width / 2, PORTRAIT_STANDARD.height / 2);
  }

  texture.refresh();
}

/**
 * Generate placeholder textures for portrait keys that did not load.
 *
 * A no-op once {@link preloadPortraitAssets} has loaded the real artwork. In a
 * headless/asset-less run it leaves every card with a usable texture, so the
 * card-face renderer never paints `__MISSING`.
 *
 * @param scene The scene whose TextureManager should be patched.
 * @returns The texture keys it created.
 */
export function ensurePortraitTextureFallbacks(scene: Phaser.Scene): string[] {
  const created: string[] = [];
  for (const entry of PORTRAIT_MANIFEST.entries) {
    const key = portraitTextureKey(entry.cardId, entry.side);
    if (scene.textures.exists(key)) continue;
    drawPortraitPlaceholder(scene, key, entry);
    if (scene.textures.exists(key)) created.push(key);
  }
  return created;
}

/** The number of portrait textures the manifest expects the scene to hold. */
export const PORTRAIT_TEXTURE_COUNT = PORTRAIT_MANIFEST.entries.length;

/** Re-export the side-qualified asset path helper for scene consumers. */
export { portraitAssetPath };
