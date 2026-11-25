/**
 * 1916: The Rising — SFX preload and `SoundManager` registration must agree on
 * one Phaser audio-cache key (RISE-0MWMQAPZO004JMH6).
 *
 * `CardGameScene.initSoundSystem(..., { namespace })` registers each logical SFX
 * key against the **namespace-scoped** asset key (`the-rising:sfx-card-draw`),
 * but the scene used to preload the assets under the **bare** logical key
 * (`sfx-card-draw`). `SoundManager.play` guards every playback with
 * `player.exists(assetKey)`, so the mismatch dropped every sound in the game
 * and the board was silent.
 *
 * These assertions drive the two real halves of that contract in Node — the
 * real `preloadRisingSfx` loader (against a fake Phaser loader) and the real
 * core `SoundManager` (against a fake player/cache, no audio device) — so a
 * future change to either half fails here instead of silently muting the game.
 * The fake cache is seeded from the keys the loader actually registers, never
 * from the helper the production path uses to compute them, so the test cannot
 * agree with a broken key shape by construction.
 */
import { describe, expect, it } from 'vitest';
import { SoundManager, type SoundPlayer } from '@core-engine/SoundManager';
import {
  THERISING_AUDIO_DIR,
  THERISING_AUDIO_FILES,
  THERISING_AUDIO_NAMESPACE,
  THERISING_SFX_KEYS,
} from '../../src/scenes/TheRisingConstants';
import {
  preloadRisingSfx,
  risingSfxAssetKey,
  type RisingAudioPathResolver,
} from '../../src/scenes/TheRisingSfx';

/** Every logical SFX key the scene registers, in declaration order. */
const LOGICAL_KEYS: readonly string[] = Object.values(THERISING_SFX_KEYS);

/**
 * The path resolver the scene injects (the core `audioPathWithFallback`).
 *
 * Modelled rather than imported so this unit test stays free of the
 * Phaser-coupled `@ui/CardGameScene` module; it is not the behaviour under
 * test.
 */
const pathResolver: RisingAudioPathResolver = (gameDir, filename) => [
  `assets/audio/${gameDir}/${filename}`,
  `assets/audio/default/${filename}`,
];

/** One recorded `scene.load.audio` call. */
interface LoadedAsset {
  key: string;
  paths: string[];
}

/**
 * A fake Phaser scene exposing only the audio loader, recording every key and
 * path list `preload` registers.
 */
function fakeSceneLoader(): {
  scene: { load: { audio: (key: string, paths: string[]) => void } };
  loaded: LoadedAsset[];
} {
  const loaded: LoadedAsset[] = [];
  return {
    scene: {
      load: {
        audio: (key: string, paths: string[]) => {
          loaded.push({ key, paths });
        },
      },
    },
    loaded,
  };
}

/** A fake Phaser audio cache holding exactly `keys`. */
function fakeAudioCache(keys: Iterable<string>): Set<string> {
  return new Set(keys);
}

/**
 * A fake `SoundPlayer` mirroring the Phaser wrapper in `CardGameScene`: it
 * records every played key and reports availability from the fake cache the
 * way `scene.sound.game.cache.audio.exists` would.
 */
function fakePlayer(cache: Set<string>): { player: SoundPlayer; played: string[] } {
  const played: string[] = [];
  return {
    player: {
      play: (key: string) => {
        played.push(key);
      },
      stop: () => undefined,
      setVolume: () => undefined,
      setMute: () => undefined,
      exists: (key: string) => cache.has(key),
    },
    played,
  };
}

/**
 * Build the manager exactly as `CardGameScene.initSoundSystem` does for this
 * scene: the game namespace plus one `register` per logical SFX key.
 */
function sceneSoundManager(player: SoundPlayer): SoundManager {
  const manager = new SoundManager(player, {
    namespace: THERISING_AUDIO_NAMESPACE,
    storage: null,
  });
  for (const key of LOGICAL_KEYS) {
    manager.register(key);
  }
  return manager;
}

describe('SFX preload and registration share one cache key', () => {
  it('preloads every SFX under the namespace-scoped cache key', () => {
    const { scene, loaded } = fakeSceneLoader();
    preloadRisingSfx(scene, pathResolver);

    expect(loaded.map((entry) => entry.key).sort()).toEqual(
      LOGICAL_KEYS.map((key) => risingSfxAssetKey(key)).sort(),
    );
    // Nothing is loaded under the bare logical key: the registration contract
    // scopes every asset key, so a bare key would never be found again.
    for (const key of LOGICAL_KEYS) {
      expect(loaded.some((entry) => entry.key === key)).toBe(false);
    }
  });

  it('reaches the player for every registered SFX after preload (the mute regression)', () => {
    const { scene, loaded } = fakeSceneLoader();
    preloadRisingSfx(scene, pathResolver);
    const cache = fakeAudioCache(loaded.map((entry) => entry.key));
    const { player, played } = fakePlayer(cache);
    const manager = sceneSoundManager(player);

    for (const key of LOGICAL_KEYS) {
      manager.play(key);
    }

    // One audible play per key, under the key the loader cached — the
    // `exists()` guard in `SoundManager.play` no longer skips any of them.
    expect(played).toEqual(LOGICAL_KEYS.map((key) => risingSfxAssetKey(key)));
  });

  it('plays nothing when the cache holds only the bare logical keys (pre-fix behaviour)', () => {
    // Reproduces the defect directly: the old preload key shape against the
    // unchanged registration contract. If this ever starts playing, the guard
    // that catches the real divergence above has lost its teeth.
    const cache = fakeAudioCache(LOGICAL_KEYS);
    const { player, played } = fakePlayer(cache);
    const manager = sceneSoundManager(player);

    for (const key of LOGICAL_KEYS) {
      manager.play(key);
    }

    expect(played).toEqual([]);
  });

  it('loads the game-specific path first with the shared default as fallback', () => {
    const { scene, loaded } = fakeSceneLoader();
    preloadRisingSfx(scene, pathResolver);

    const slash = loaded.find(
      (entry) => entry.key === risingSfxAssetKey(THERISING_SFX_KEYS.ATTACK_SLASH),
    );
    expect(slash?.paths).toEqual([
      `assets/audio/${THERISING_AUDIO_DIR}/${THERISING_AUDIO_FILES.ATTACK_SLASH}`,
      `assets/audio/default/${THERISING_AUDIO_FILES.ATTACK_SLASH}`,
    ]);
  });

  it('leaves a key whose asset failed to load silent instead of throwing', () => {
    const { scene, loaded } = fakeSceneLoader();
    preloadRisingSfx(scene, pathResolver);
    const cache = fakeAudioCache(
      loaded
        .map((entry) => entry.key)
        .filter((key) => key !== risingSfxAssetKey(THERISING_SFX_KEYS.ATTACK_SLASH)),
    );
    const { player, played } = fakePlayer(cache);
    const manager = sceneSoundManager(player);

    expect(() => manager.play(THERISING_SFX_KEYS.ATTACK_SLASH)).not.toThrow();
    expect(played).toEqual([]);
    manager.play(THERISING_SFX_KEYS.SPIRIT_PLACE);
    expect(played).toEqual([risingSfxAssetKey(THERISING_SFX_KEYS.SPIRIT_PLACE)]);
  });

  it('stays silent while muted, even with the key wiring fixed', () => {
    const { scene, loaded } = fakeSceneLoader();
    preloadRisingSfx(scene, pathResolver);
    const cache = fakeAudioCache(loaded.map((entry) => entry.key));
    const { player, played } = fakePlayer(cache);
    const manager = sceneSoundManager(player);

    manager.setMute(true);
    for (const key of LOGICAL_KEYS) {
      manager.play(key);
    }
    expect(played).toEqual([]);

    manager.setMute(false);
    manager.play(THERISING_SFX_KEYS.SPIRIT_PLACE);
    expect(played).toEqual([risingSfxAssetKey(THERISING_SFX_KEYS.SPIRIT_PLACE)]);
  });

  it('has a committed audio file for every logical SFX key', () => {
    for (const name of Object.keys(THERISING_SFX_KEYS)) {
      expect(THERISING_AUDIO_FILES[name as keyof typeof THERISING_AUDIO_FILES]).toMatch(
        /\.wav$/,
      );
    }
  });
});
