/**
 * Unit tests for The Rising's Game Events palette (RISE-0MW0V2CQ2006JDQV).
 *
 * The palette is pure, Phaser-free data, so the contract can be pinned without
 * a browser:
 *   - every event name the game can emit has a colour and a tag (AC2/AC4),
 *   - the producer's three examples hold (placement green, draw orange,
 *     face-off red),
 *   - every colour in every palette clears WCAG AA 4.5:1 on the overlay
 *     background (AC5),
 *   - the ASCII tag is identical in both palettes (AC4).
 */

import { describe, it, expect } from 'vitest';
import {
  EVENT_LOG_BACKGROUND_COLOUR,
  THERISING_COLOUR_BLIND_SAFE_PALETTE,
  THERISING_DEFAULT_PALETTE,
  THERISING_EVENT_NAMES,
  THERISING_EVENT_OVERRIDES,
  THERISING_EVENT_PALETTES,
  THERISING_EVENT_TAGS,
  type TheRisingEventCategory,
} from '../../src/TheRisingEventPalette';
import { THERISING_EVENT_CATALOGUE } from '../../src/TheRisingEvents';

/**
 * The engine names The Rising emits directly (`turn-started` /
 * `turn-completed` / `undo` / `redo`). They are not in
 * `THERISING_EVENT_CATALOGUE`, which documents only the game's own vocabulary.
 */
const ENGINE_EVENT_NAMES = ['turn-started', 'turn-completed', 'undo', 'redo'] as const;

// ── Colour maths ────────────────────────────────────────────

/** Convert one sRGB channel (0–255) to its linear-light value. */
function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an `#rrggbb` colour. */
function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/** WCAG contrast ratio between two `#rrggbb` colours. */
function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

// ── Exhaustive coverage (AC2) ───────────────────────────────

describe('The Rising event palette — exhaustive coverage', () => {
  it('covers every catalogue name plus the engine names the game emits', () => {
    const expected = [
      ...THERISING_EVENT_CATALOGUE.map((entry) => entry.name),
      ...ENGINE_EVENT_NAMES,
    ].sort();

    expect([...THERISING_EVENT_NAMES].sort()).toEqual(expected);
  });

  it('declares no duplicate event names', () => {
    expect(new Set(THERISING_EVENT_NAMES).size).toBe(THERISING_EVENT_NAMES.length);
  });

  it.each(THERISING_EVENT_PALETTES.map((palette) => [palette.label, palette] as const))(
    'maps every event name to an explicit colour in the %s palette',
    (_label, palette) => {
      for (const name of THERISING_EVENT_NAMES) {
        expect(palette.colours[name], `${palette.id} is missing ${name}`).toBeDefined();
        expect(palette.colours[name]).toMatch(/^#[0-9a-fA-F]{6}$/);
        // An explicitly mapped colour must not silently be the fallback.
        expect(palette.colours[name]).not.toBe(palette.fallback);
      }
    },
  );
});

// ── Producer's pinned examples (AC2) ────────────────────────

describe('The Rising event palette — pinned example hues', () => {
  it('renders card placement green', () => {
    expect(THERISING_DEFAULT_PALETTE.colours['placement-attempted']).toBe('#169B62');
    expect(THERISING_DEFAULT_PALETTE.colours['adversary-played']).toBe('#169B62');
  });

  it('renders draw orange', () => {
    expect(THERISING_DEFAULT_PALETTE.colours.draw).toBe('#FFB347');
    expect(THERISING_DEFAULT_PALETTE.colours['adversary-draw']).toBe('#FFB347');
  });

  it('renders face-off red', () => {
    expect(THERISING_DEFAULT_PALETTE.colours['face-off']).toBe('#FF6B6B');
  });
});

// ── Category defaults with per-event override (AC2) ─────────

describe('The Rising event palette — categories and overrides', () => {
  it('groups the face-off family under the contest colour', () => {
    const contest = THERISING_DEFAULT_PALETTE.colours;
    for (const name of ['face-off', 'immediate-face-off', 'attrition', 'both-card-vp', 'timeline-shift']) {
      expect(contest[name]).toBe('#FF6B6B');
    }
  });

  it('overrides attrition-wipe with its own stronger colour and WIPE tag', () => {
    expect(THERISING_EVENT_OVERRIDES['attrition-wipe']).toBeDefined();
    expect(THERISING_DEFAULT_PALETTE.colours['attrition-wipe']).toBe('#FF3B30');
    expect(THERISING_COLOUR_BLIND_SAFE_PALETTE.colours['attrition-wipe']).toBe('#FF4D2E');
    expect(THERISING_EVENT_TAGS['attrition-wipe']).toBe('WIPE');
    // The override must be distinguishable from the category default it replaces.
    expect(THERISING_DEFAULT_PALETTE.colours['attrition-wipe']).not.toBe(
      THERISING_DEFAULT_PALETTE.colours['face-off'],
    );
  });

  it('offers at least two palettes with distinct ids and labels', () => {
    expect(THERISING_EVENT_PALETTES.length).toBeGreaterThanOrEqual(2);
    const ids = THERISING_EVENT_PALETTES.map((palette) => palette.id);
    const labels = THERISING_EVENT_PALETTES.map((palette) => palette.label);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(labels).size).toBe(labels.length);
    expect(ids).toContain('default');
    expect(ids).toContain('colour-blind-safe');
  });

  it('assigns a colour-blind-safe hue distinct from the default for each category', () => {
    for (const name of THERISING_EVENT_NAMES) {
      expect(THERISING_COLOUR_BLIND_SAFE_PALETTE.colours[name]).not.toBe(
        THERISING_DEFAULT_PALETTE.colours[name],
      );
    }
  });
});

// ── Tags (AC4) ──────────────────────────────────────────────

describe('The Rising event palette — ASCII category tags', () => {
  it('supplies a short uppercase ASCII tag for every event name', () => {
    for (const name of THERISING_EVENT_NAMES) {
      const tag = THERISING_EVENT_TAGS[name];
      expect(tag, `${name} has no tag`).toBeDefined();
      expect(tag).toMatch(/^[A-Z]{2,8}$/);
    }
  });

  it('renders the tag palette-independently: both palettes carry identical tags', () => {
    expect(THERISING_DEFAULT_PALETTE.tags).toEqual(THERISING_COLOUR_BLIND_SAFE_PALETTE.tags);
    expect(THERISING_DEFAULT_PALETTE.tags).toBe(THERISING_EVENT_TAGS);
  });

  it('uses a distinct tag per category', () => {
    const tagsByCategory: Record<TheRisingEventCategory, string> = {
      placement: 'PLACE',
      draw: 'DRAW',
      discard: 'DISCARD',
      moment: 'MOMENT',
      contest: 'CONTEST',
      score: 'SCORE',
      lifecycle: 'END',
      engine: 'ENGINE',
    };
    expect(new Set(Object.values(tagsByCategory)).size).toBe(
      Object.values(tagsByCategory).length,
    );
    expect(THERISING_EVENT_TAGS['placement-attempted']).toBe(tagsByCategory.placement);
    expect(THERISING_EVENT_TAGS['game-end']).toBe(tagsByCategory.lifecycle);
    expect(THERISING_EVENT_TAGS['undo']).toBe(tagsByCategory.engine);
  });
});

// ── Contrast gate (AC5) ─────────────────────────────────────

describe('The Rising event palette — WCAG AA contrast', () => {
  it.each(THERISING_EVENT_PALETTES.map((palette) => [palette.label, palette] as const))(
    'every colour in the %s palette clears 4.5:1 on the overlay background',
    (_label, palette) => {
      for (const name of THERISING_EVENT_NAMES) {
        const colour = palette.colours[name];
        const ratio = contrastRatio(colour, EVENT_LOG_BACKGROUND_COLOUR);
        expect(
          ratio,
          `${palette.id}/${name} (${colour}) is ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('the default palette and the colour-blind-safe palette both clear the gate', () => {
    const all = [
      ...Object.values(THERISING_DEFAULT_PALETTE.colours),
      ...Object.values(THERISING_COLOUR_BLIND_SAFE_PALETTE.colours),
    ];
    for (const colour of all) {
      expect(contrastRatio(colour, EVENT_LOG_BACKGROUND_COLOUR)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
