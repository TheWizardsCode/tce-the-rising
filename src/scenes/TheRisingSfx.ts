/**
 * 1916: The Rising — SFX assets loaded under the key `SoundManager` addresses.
 *
 * The scene hands its SFX catalogue to the shared engine
 * (`initSoundSystem(..., { namespace: THERISING_AUDIO_NAMESPACE })`), and
 * `SoundManager.register` scopes every registered **asset** key with that
 * namespace (`the-rising:sfx-card-draw`) while game code keeps addressing the
 * bare **logical** key (`sfx-card-draw`). `SoundManager.play` then guards the
 * playback with `player.exists(assetKey)`.
 *
 * The assets must therefore be cached under exactly the scoped key, which is
 * what {@link preloadRisingSfx} does through {@link risingSfxAssetKey}. Loading
 * them under the bare logical key instead makes every `exists()` guard fail and
 * silently mutes the whole game — the defect fixed by RISE-0MWMQAPZO004JMH6.
 * Both halves of the contract are pinned by `tests/the-rising/TheRisingSfx.test.ts`.
 *
 * - {@link risingSfxAssetKey} is the single logical→cache key rule shared by
 *   the preload and the animator's `safePlaySound` fallback.
 * - {@link preloadRisingSfx} loads every catalogue entry (game-specific path
 *   first, the shared default alongside, so a distribution that omits an
 *   optional SFX still resolves the fallback).
 *
 * @module src/scenes/TheRisingSfx
 */

import {
  THERISING_AUDIO_DIR,
  THERISING_AUDIO_FILES,
  THERISING_AUDIO_NAMESPACE,
  THERISING_SFX_KEYS,
} from './TheRisingConstants';

/**
 * Resolve the candidate URLs for one SFX file: the game-specific path first,
 * then the shared default. Satisfied by the core `audioPathWithFallback`.
 *
 * Injected rather than imported so this module carries no Phaser-coupled
 * dependency and the preload can be driven by a unit test without an audio
 * device.
 */
export type RisingAudioPathResolver = (gameDir: string, filename: string) => string[];

/**
 * The slice of a Phaser scene the SFX preload drives.
 *
 * Satisfied by `Phaser.Scene`; kept structural so a test can pass a fake.
 */
export interface RisingSfxLoaderScene {
  load: {
    audio: (key: string, paths: string[]) => unknown;
  };
}

/**
 * The Phaser audio-cache key a logical SFX key is loaded under.
 *
 * One rule for the whole SFX catalogue: the scene preloads under this key and
 * {@link TheRisingAnimator}'s bare-scene fallback plays it, so the key the
 * cache holds is by construction the asset key `SoundManager.register` computes
 * from the same logical key (RISE-0MWMQAPZO004JMH6).
 *
 * @param logicalKey A value of {@link THERISING_SFX_KEYS}, e.g. `sfx-card-swap`.
 * @returns The namespace-scoped cache key, e.g. `the-rising:sfx-card-swap`.
 */
export function risingSfxAssetKey(logicalKey: string): string {
  return `${THERISING_AUDIO_NAMESPACE}:${logicalKey}`;
}

/**
 * Load every catalogue SFX during the scene's preload, under the cache key
 * `SoundManager` will address.
 *
 * A catalogue entry with no file mapping is skipped, and a distribution that
 * omits an asset leaves that key absent from the cache — `SoundManager` skips a
 * key whose asset never loaded rather than throwing (CG-0MUVJWSZO004KZTA).
 *
 * @param scene               The scene whose loader registers the assets.
 * @param audioPathWithFallback The core path resolver (game-specific, then the
 *                              shared default).
 */
export function preloadRisingSfx(
  scene: RisingSfxLoaderScene,
  audioPathWithFallback: RisingAudioPathResolver,
): void {
  for (const [name, key] of Object.entries(THERISING_SFX_KEYS)) {
    const file = THERISING_AUDIO_FILES[name as keyof typeof THERISING_SFX_KEYS];
    if (!file) continue;
    scene.load.audio(
      risingSfxAssetKey(key),
      audioPathWithFallback(THERISING_AUDIO_DIR, file),
    );
  }
}
