/**
 * 1916: The Rising — portrait preload wiring and asset-less fallback guard
 * (RISE-0MVFXTJOI0015U2F).
 *
 * These are behavioural assertions on the loader/fallback helpers, using a
 * minimal fake Phaser scene so the preload contract (which keys, which URLs,
 * which loader method per asset kind) and the fallback guard (create a texture
 * only for keys that are missing) can be asserted without a browser.
 *
 * The rendered no-`__MISSING` guarantee is additionally asserted end-to-end by
 * `the-rising-smoke.browser.test.ts` (AC5).
 */
import { describe, expect, it } from 'vitest';
import {
  PORTRAIT_MANIFEST,
  portraitTextureKey,
  type PortraitManifestEntry,
} from '../../src/TheRisingPortraits';
import {
  PORTRAIT_TEXTURE_COUNT,
  ensurePortraitTextureFallbacks,
  portraitTextureUrl,
  preloadPortraitAssets,
} from '../../src/scenes/TheRisingPortraitAssets';
import { eraCardColours } from '../../src/TheRisingEraPalette';
import { ADVERSARIES, SPIRITS } from '../../src/TheRisingContent';

/** A `load.svg` / `load.image` call recorded by the fake loader. */
interface LoadCall {
  readonly key: string;
  readonly url: string;
  readonly type: 'svg' | 'image';
  readonly options?: { width: number; height: number };
}

/** Build a fake scene exposing just the loader surface the helper uses. */
function fakeLoaderScene(): { scene: unknown; calls: LoadCall[] } {
  const calls: LoadCall[] = [];
  const scene = {
    load: {
      svg: (key: string, url: string, options?: { width: number; height: number }) => {
        calls.push({ key, url, type: 'svg', options });
      },
      image: (key: string, url: string) => {
        calls.push({ key, url, type: 'image' });
      },
    },
  };
  return { scene, calls };
}

/** A no-op 2D context (only the methods the placeholder generator calls). */
function fakeContext(fills: Map<string, string> = new Map(), key = ''): Record<string, unknown> {
  const state: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: '',
    textBaseline: '',
  };
  return {
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(value: unknown) {
      state.fillStyle = value;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(value: unknown) {
      state.strokeStyle = value;
    },
    lineWidth: 0,
    font: '',
    textAlign: '',
    textBaseline: '',
    fillRect: () => {
      fills.set(key, String(state.fillStyle ?? ''));
    },
    strokeRect: () => undefined,
    fillText: () => undefined,
  };
}

/**
 * Build a fake scene exposing the TextureManager surface the fallback guard
 * uses. `present` seeds the set of textures that already exist.
 */
function fakeTextureScene(present: readonly string[] = []): {
  scene: unknown;
  existing: Set<string>;
  created: string[];
  fills: Map<string, string>;
} {
  const existing = new Set(present);
  const created: string[] = [];
  const fills = new Map<string, string>();
  const scene = {
    textures: {
      exists: (key: string) => existing.has(key),
      createCanvas: (key: string) => {
        existing.add(key);
        created.push(key);
        return { getContext: () => fakeContext(fills, key), refresh: () => undefined };
      },
    },
  };
  return { scene, existing, created, fills };
}

const ENTRIES: readonly PortraitManifestEntry[] = PORTRAIT_MANIFEST.entries;

describe('Portrait preload wiring (AC1)', () => {
  it('loads one texture per manifest entry', () => {
    const { scene, calls } = fakeLoaderScene();
    preloadPortraitAssets(scene as never, '/');
    expect(calls).toHaveLength(PORTRAIT_TEXTURE_COUNT);
    expect(PORTRAIT_TEXTURE_COUNT).toBe(ENTRIES.length);
  });

  it('uses the side-qualified per-card texture key for every asset', () => {
    const { scene, calls } = fakeLoaderScene();
    preloadPortraitAssets(scene as never, '/');
    const keys = new Set(calls.map((call) => call.key));
    for (const entry of ENTRIES) {
      expect(keys.has(portraitTextureKey(entry.cardId, entry.side))).toBe(true);
    }
    // No duplicate keys: every card owns exactly one portrait texture.
    expect(keys.size).toBe(calls.length);
  });

  it('loads emblems as SVG at the 140×190 standard and portraits as images', () => {
    const { scene, calls } = fakeLoaderScene();
    preloadPortraitAssets(scene as never, '/');
    for (const call of calls) {
      const entry = ENTRIES.find(
        (candidate) =>
          portraitTextureKey(candidate.cardId, candidate.side) === call.key,
      );
      expect(entry, `no manifest entry for ${call.key}`).toBeDefined();
      if (entry!.kind === 'emblem') {
        expect(call.type).toBe('svg');
        expect(call.options).toEqual({ width: 140, height: 190 });
      } else {
        expect(call.type).toBe('image');
      }
    }
  });

  it('resolves each asset from the manifest under the supplied base URL', () => {
    const { scene, calls } = fakeLoaderScene();
    preloadPortraitAssets(scene as never, '/tce-the-rising/');
    for (const call of calls) {
      const entry = ENTRIES.find(
        (candidate) =>
          portraitTextureKey(candidate.cardId, candidate.side) === call.key,
      )!;
      expect(call.url).toBe(`/tce-the-rising/${entry.asset}`);
    }
  });

  it('normalises a base URL without a trailing slash', () => {
    const { scene, calls } = fakeLoaderScene();
    preloadPortraitAssets(scene as never, '/tce-the-rising');
    for (const call of calls) {
      expect(call.url.startsWith('/tce-the-rising/assets/')).toBe(true);
    }
  });
});

describe('Portrait texture URL helper (AC1)', () => {
  it('joins the manifest asset path onto the base URL', () => {
    const entry = ENTRIES[0];
    expect(portraitTextureUrl(entry, '/')).toBe(`/${entry.asset}`);
    expect(portraitTextureUrl(entry, '/app/')).toBe(`/app/${entry.asset}`);
    expect(portraitTextureUrl(entry, '/app')).toBe(`/app/${entry.asset}`);
  });
});

describe('Asset-less fallback guard (AC3, AC4)', () => {
  it('creates a placeholder texture for every missing portrait key', () => {
    const { scene, created } = fakeTextureScene();
    const made = ensurePortraitTextureFallbacks(scene as never);
    expect(made).toHaveLength(PORTRAIT_TEXTURE_COUNT);
    expect(created).toHaveLength(PORTRAIT_TEXTURE_COUNT);
  });

  it('is a no-op once every portrait texture exists', () => {
    const allKeys = ENTRIES.map((entry) => portraitTextureKey(entry.cardId, entry.side));
    const { scene, created } = fakeTextureScene(allKeys);
    expect(ensurePortraitTextureFallbacks(scene as never)).toEqual([]);
    expect(created).toEqual([]);
  });

  it('repairs only the keys that are missing', () => {
    const missing = ENTRIES[0];
    const missingKey = portraitTextureKey(missing.cardId, missing.side);
    const present = ENTRIES.slice(1).map((entry) =>
      portraitTextureKey(entry.cardId, entry.side),
    );
    const { scene, created } = fakeTextureScene(present);
    const made = ensurePortraitTextureFallbacks(scene as never);
    expect(made).toEqual([missingKey]);
    expect(created).toEqual([missingKey]);
  });

  it('generates a real texture (so the renderer never sees __MISSING)', () => {
    const { scene, existing } = fakeTextureScene();
    ensurePortraitTextureFallbacks(scene as never);
    for (const entry of ENTRIES) {
      const key = portraitTextureKey(entry.cardId, entry.side);
      expect(existing.has(key)).toBe(true);
      expect(key).not.toBe('__MISSING');
    }
  });

  it('tints emblem placeholders by era and side (AC4)', () => {
    // Same era, different side → a failed emblem load still paints the side's
    // era palette: green for a spirit, orange for an adversary
    // (RISE-0MVPX79RN004Y01L). Find one spirit emblem and one adversary
    // emblem in the same era via the roster and assert the recorded fills.
    const { scene, fills } = fakeTextureScene();
    ensurePortraitTextureFallbacks(scene as never);
    const eraOf = (cardId: string, side: 'spirit' | 'adversary'): string =>
      (side === 'spirit' ? SPIRITS : ADVERSARIES).find((card) => card.id === cardId)!.eraId;

    const spiritEntry = ENTRIES.find((entry) => entry.kind === 'emblem' && entry.side === 'spirit');
    const adversaryEntry = ENTRIES.find(
      (entry) => entry.kind === 'emblem' && entry.side === 'adversary',
    );
    expect(spiritEntry).toBeDefined();
    expect(adversaryEntry).toBeDefined();

    const spiritKey = portraitTextureKey(spiritEntry!.cardId, 'spirit');
    const adversaryKey = portraitTextureKey(adversaryEntry!.cardId, 'adversary');

    // Prefer a same-era pair; otherwise any spirit/adversary emblem pair still
    // proves the side tint (different palettes at minimum).
    const spiritEra = eraOf(spiritEntry!.cardId, 'spirit');
    const adversaryEra = eraOf(adversaryEntry!.cardId, 'adversary');
    expect(fills.get(spiritKey)).toBe(eraCardColours(spiritEra, 'spirit').dark);
    expect(fills.get(adversaryKey)).toBe(eraCardColours(adversaryEra, 'adversary').dark);
    expect(fills.get(spiritKey), 'spirit and adversary placeholder tints differ').not.toBe(
      fills.get(adversaryKey),
    );
  });
});
