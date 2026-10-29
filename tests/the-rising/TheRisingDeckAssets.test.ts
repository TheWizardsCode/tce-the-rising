/**
 * 1916: The Rising — side → deck-back resolution (RISE-0MVLFH6R6005P4AP AC3).
 *
 * A face-down card in a hand must paint the same back as the draw deck it came
 * from, so the hand and deck paths resolve their texture key through one
 * helper. These assertions pin that single rule — the helper maps each side to
 * the already-exported `RISING_DECK_BACK_KEYS` entry (never a second mapping,
 * never the shared `card_back`) — and that the asset-less fallback covers every
 * key a hand can paint (AC4).
 */
import { describe, expect, it } from 'vitest';
import {
  RISING_ADVERSARY_BACK_KEY,
  RISING_DECK_BACK_KEYS,
  RISING_PLAYER_BACK_KEY,
  deckBackKey,
  ensureDeckBackFallbacks,
} from '../../src/scenes/TheRisingDeckAssets';

/** A fake Graphics surface the placeholder generator drives. */
function fakeGraphics(existing: Set<string>, created: string[]): Record<string, unknown> {
  return {
    fillStyle: () => undefined,
    fillRoundedRect: () => undefined,
    lineStyle: () => undefined,
    strokeRoundedRect: () => undefined,
    generateTexture: (key: string) => {
      existing.add(key);
      created.push(key);
    },
    destroy: () => undefined,
  };
}

/**
 * Build a fake scene exposing just the Graphics/TextureManager surface the
 * fallback guard uses. `present` seeds the textures that already exist.
 */
function fakeTextureScene(present: readonly string[] = []): {
  scene: unknown;
  created: string[];
} {
  const existing = new Set(present);
  const created: string[] = [];
  const scene = {
    add: { graphics: () => fakeGraphics(existing, created) },
    textures: { exists: (key: string) => existing.has(key) },
  };
  return { scene, created };
}

describe('deckBackKey — one rule for deck, hand and deal overlay (AC3)', () => {
  it('resolves the player side to the green player deck back', () => {
    expect(deckBackKey('player')).toBe(RISING_PLAYER_BACK_KEY);
    expect(deckBackKey('player')).toBe('rising-card-back-player');
  });

  it('resolves the adversary side to the orange adversary deck back', () => {
    expect(deckBackKey('adversary')).toBe(RISING_ADVERSARY_BACK_KEY);
    expect(deckBackKey('adversary')).toBe('rising-card-back-adversary');
  });

  it('is the deck-back map itself, so there is exactly one side→key mapping', () => {
    expect(deckBackKey('player')).toBe(RISING_DECK_BACK_KEYS.player);
    expect(deckBackKey('adversary')).toBe(RISING_DECK_BACK_KEYS.adversary);
  });

  it('never resolves a hand back to the shared card_back', () => {
    expect(deckBackKey('player')).not.toBe('card_back');
    expect(deckBackKey('adversary')).not.toBe('card_back');
  });
});

describe('Asset-less fallback covers every key a hand paints (AC4)', () => {
  it('creates a placeholder for each deckBackKey result when the art is missing', () => {
    const { scene, created } = fakeTextureScene();
    const made = ensureDeckBackFallbacks(scene as never);
    const sides = ['player', 'adversary'] as const;
    expect(made).toHaveLength(sides.length);
    expect(created).toHaveLength(sides.length);
    for (const side of sides) {
      const key = deckBackKey(side);
      expect(created).toContain(key);
      expect(key).not.toBe('__MISSING');
    }
  });

  it('is a no-op once both deck backs already exist', () => {
    const { scene, created } = fakeTextureScene(Object.values(RISING_DECK_BACK_KEYS));
    expect(ensureDeckBackFallbacks(scene as never)).toEqual([]);
    expect(created).toEqual([]);
  });
});
