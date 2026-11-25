/**
 * 1916: The Rising — arena backdrop asset and cadence (parent AC1/AC3).
 *
 * Every face-off resolution presents on a full-screen arena: a black backdrop
 * with a two-tone border (top half Irish-tricolour orange, bottom half green).
 * These are pure assertions on the arena's committed asset and its cadence
 * constants:
 *
 * - the backdrop file exists at the committed public asset path and keeps the
 *   black + orange/green two-tone shape of its spec;
 * - the scene's preload helper resolves the URL from a Vite base and the
 *   asset-less guard draws the deterministic fallback texture;
 * - the arena cadence constants (fade durations, row anchors, border colours)
 *   live in TheRisingConstants and the stage budget assertion holds for the
 *   shipped fades and rejects an over-budget re-tune.
 */
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RISING_ARENA_BACKDROP_ASSET,
  arenaBackdropUrl,
  ensureRisingArenaBackdrop,
} from '../../src/scenes/TheRisingArenaBackdrop';
import {
  RISING_ARENA_ADVERSARY_ROW_Y,
  RISING_ARENA_BACKDROP_DEPTH,
  RISING_ARENA_BACKDROP_FILL,
  RISING_ARENA_BACKDROP_KEY,
  RISING_ARENA_BORDER_BOTTOM_COLOUR,
  RISING_ARENA_BORDER_TOP_COLOUR,
  RISING_ARENA_BORDER_WIDTH,
  RISING_ARENA_CARD_LIFT_DURATION,
  RISING_ARENA_CLEAR_FADE_DURATION,
  RISING_ARENA_MAX_FADE_DURATION,
  RISING_ARENA_PLAYER_ROW_Y,
  RISING_ARENA_REVEAL_FADE_DURATION,
  RISING_ARENA_ROW_DEPTH,
  RISING_ARENA_STAGE_REVEAL_MS,
  arenaFadeFitsBudget,
  stageRevealFitsBudget,
} from '../../src/scenes/TheRisingConstants';

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

describe('Arena backdrop asset (parent AC1)', () => {
  it('is committed at the public asset path', () => {
    const asset = path.join(REPO_ROOT, 'public', RISING_ARENA_BACKDROP_ASSET);
    expect(existsSync(asset)).toBe(true);
  });

  it('is a black stage with a two-tone border (top orange, bottom green)', () => {
    const asset = path.join(REPO_ROOT, 'public', RISING_ARENA_BACKDROP_ASSET);
    const svg = require('node:fs').readFileSync(asset, 'utf8');
    // The stage base is plain black.
    expect(svg).toContain('fill="#000000"');
    // The top half of the frame is the Irish-tricolour orange (adversary side).
    expect(svg).toContain('#FF883E');
    // The bottom half is the Irish-tricolour green (player side).
    expect(svg).toContain('#169B62');
    // The frame is a literal two halves: orange rects above the vertical
    // midpoint (360 of 720) and green rects below it.
    expect(svg).toContain('height="360"');
    expect(svg).toContain('y="696"');
  });

  it('bears the exported texture key', () => {
    expect(RISING_ARENA_BACKDROP_KEY).toBe('rising-arena-backdrop');
  });

  it('resolves the loader URL from a Vite base (Pages sub-path and root)', () => {
    expect(arenaBackdropUrl('/')).toBe('/assets/games/the-rising/arena-backdrop.svg');
    expect(arenaBackdropUrl('/tce-the-rising/')).toBe(
      '/tce-the-rising/assets/games/the-rising/arena-backdrop.svg',
    );
  });
});

describe('Arena backdrop fallback guard (asset-less runs)', () => {
  it('creates the deterministic texture when the committed asset is absent', () => {
    const created: string[] = [];
    const scene = {
      textures: { exists: (key: string) => created.includes(key) },
      add: {
        graphics: () => ({
          fillStyle: () => undefined,
          fillRect: () => undefined,
          generateTexture: (key: string) => {
            created.push(key);
          },
          destroy: () => undefined,
        }),
      },
    };
    const key = ensureRisingArenaBackdrop(scene as never);
    expect(key).toBe(RISING_ARENA_BACKDROP_KEY);
    expect(created).toContain(RISING_ARENA_BACKDROP_KEY);
  });

  it('is a no-op once the texture already exists', () => {
    const created: string[] = [RISING_ARENA_BACKDROP_KEY];
    const scene = {
      textures: { exists: (key: string) => created.includes(key) },
      add: {
        graphics: () => {
          throw new Error('must not draw when the texture already exists');
        },
      },
    };
    expect(ensureRisingArenaBackdrop(scene as never)).toBe(RISING_ARENA_BACKDROP_KEY);
  });
});

describe('Arena cadence constants and budget assertion (parent AC3)', () => {
  it('ships named fade durations and border colours in TheRisingConstants', () => {
    expect(RISING_ARENA_REVEAL_FADE_DURATION).toBeGreaterThan(0);
    expect(RISING_ARENA_CLEAR_FADE_DURATION).toBeGreaterThan(0);
    // The two-tone border: adversary orange above, player green below — the
    // game's side colours from the era strip.
    expect(RISING_ARENA_BORDER_TOP_COLOUR).toBe(0xff883e);
    expect(RISING_ARENA_BORDER_BOTTOM_COLOUR).toBe(0x169b62);
    expect(RISING_ARENA_BACKDROP_FILL).toBe(0x000000);
    expect(RISING_ARENA_BORDER_WIDTH).toBeGreaterThan(0);
  });

  it('ships the two opposing row anchors (adversary row above player row)', () => {
    expect(RISING_ARENA_ADVERSARY_ROW_Y).toBeLessThan(RISING_ARENA_PLAYER_ROW_Y);
    expect(RISING_ARENA_ADVERSARY_ROW_Y).toBeGreaterThan(0);
    expect(RISING_ARENA_PLAYER_ROW_Y).toBeLessThan(1);
  });

  it('keeps the backdrop below the contesting rows', () => {
    expect(RISING_ARENA_BACKDROP_DEPTH).toBeLessThan(RISING_ARENA_ROW_DEPTH);
    // Above the whole tableau (the face-off panel and the discard flight).
    expect(RISING_ARENA_BACKDROP_DEPTH).toBeGreaterThan(22);
  });

  it('accepts the shipped fade durations against the stage budget', () => {
    expect(arenaFadeFitsBudget(RISING_ARENA_REVEAL_FADE_DURATION)).toBe(true);
    expect(arenaFadeFitsBudget(RISING_ARENA_CLEAR_FADE_DURATION)).toBe(true);
    // A single fade must never stretch the stage past the named budget.
    expect(RISING_ARENA_REVEAL_FADE_DURATION).toBeLessThanOrEqual(RISING_ARENA_MAX_FADE_DURATION);
    expect(RISING_ARENA_CLEAR_FADE_DURATION).toBeLessThanOrEqual(RISING_ARENA_MAX_FADE_DURATION);
  });

  it('rejects an over-budget fade loudly (a future re-tune cannot silently stretch the stage)', () => {
    expect(() => arenaFadeFitsBudget(RISING_ARENA_MAX_FADE_DURATION + 1)).toThrow(
      /Arena fade exceeds budget/,
    );
  });
});

describe('Stage reveal cadence (RISE-0MWGQKRP9001R7PW, parent AC1/AC5)', () => {
  it('ships a lift duration and a derived reveal total for the stage reveal', () => {
    expect(RISING_ARENA_CARD_LIFT_DURATION).toBeGreaterThan(0);
    // The reveal settles on the longer of the fade and the lift (they run in
    // parallel), so the total is a derived max, never a hardcoded window.
    expect(RISING_ARENA_STAGE_REVEAL_MS).toBe(
      Math.max(RISING_ARENA_REVEAL_FADE_DURATION, RISING_ARENA_CARD_LIFT_DURATION),
    );
  });

  it('accepts the shipped reveal against the stage budget (parent AC5)', () => {
    expect(stageRevealFitsBudget(
      RISING_ARENA_REVEAL_FADE_DURATION,
      RISING_ARENA_CARD_LIFT_DURATION,
    )).toBe(true);
    expect(RISING_ARENA_STAGE_REVEAL_MS).toBeLessThanOrEqual(RISING_ARENA_MAX_FADE_DURATION);
  });

  it('rejects an over-budget reveal loudly (a re-tune cannot silently stretch the arena)', () => {
    expect(() => stageRevealFitsBudget(
      RISING_ARENA_MAX_FADE_DURATION,
      RISING_ARENA_MAX_FADE_DURATION + 1,
    )).toThrow(/Stage reveal exceeds budget/);
  });
});

describe('Arena presentation documentation (parent AC6, RISE-0MWGQMJT60021H0C)', () => {
  const readme = require('node:fs').readFileSync(
    path.join(REPO_ROOT, 'README.md'),
    'utf8',
  ) as string;

  it('documents the full-screen arena: backdrop, rows, weakest-first duels and the clear', () => {
    expect(readme).toContain('**The arena** (RISE-0MWER4KHI0004GF4)');
    // The stage itself.
    expect(readme).toContain('full-screen stage');
    expect(readme).toContain('two-tone border');
    expect(readme).toContain('weakest → strongest');
    // The three beats, by their named choreography entry points.
    expect(readme).toContain('stageReveal');
    expect(readme).toContain('composeArenaRows');
    expect(readme).toContain('arenaDuelSequence');
    expect(readme).toContain('stageClear');
  });

  it('names the arena cadence constants it ships, so a re-tune is documented', () => {
    for (const constant of [
      'RISING_ARENA_REVEAL_FADE_DURATION',
      'RISING_ARENA_CARD_LIFT_DURATION',
      'RISING_ARENA_CLEAR_FADE_DURATION',
      'RISING_ARENA_CARD_RETURN_DURATION',
      'RISING_ARENA_STAGE_REVEAL_MS',
      'RISING_ARENA_STAGE_CLEAR_MS',
      'RISING_ARENA_BACKDROP_DEPTH',
      'RISING_ARENA_ROW_DEPTH',
      'RISING_ARENA_REDUCED_MOTION_TRAVEL_MS',
    ]) {
      expect(readme, `${constant} is documented`).toContain(constant);
    }
  });

  it('documents the reduced-motion static arena and the presentation-only contract', () => {
    expect(readme).toContain('statically');
    expect(readme).toContain('Presentation only');
    expect(readme).toContain('byte-identical to the un-staged resolution');
    // The committed backdrop asset is named alongside its deterministic fallback.
    expect(readme).toContain('arena-backdrop.svg');
    expect(readme).toContain('deterministic texture fallback');
  });
});
