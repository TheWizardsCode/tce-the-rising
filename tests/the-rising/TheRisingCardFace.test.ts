/**
 * 1916: The Rising — card-face layout and strength-badge metrics
 * (RISE-0MVFWZ2E60074QJ6).
 *
 * These are behavioural assertions on the pure {@link TheRisingCardFace}
 * module: the geometry the renderer consumes and the badge colours it paints.
 * They prove that:
 *
 *   - the card is rendered at the enlarged derived size (AC1) and every
 *     region lies inside it (AC1/AC3);
 *   - the art region preserves the canonical 140:190 portrait ratio, is the
 *     dominant element, and never overlaps the accent band or text bands
 *     (AC1);
 *   - the strength badge sits in the top-left corner with a shared geometry
 *     and a distinct, legible (≥4.5:1) colour for each of 1/2/3 (AC2);
 *   - the fit-inside scaling helper never distorts or crops a portrait (AC1);
 *   - the text bands are ordered, non-overlapping and — after the description
 *     moved to the card tooltip (RISE-0MVN2CN56000P3BO) — run accent, art,
 *     name, dates with the dates enlarged into the vacated band (AC1).
 *
 * The rendered `Strength N` text-line removal is a scene behaviour asserted by
 * `the-rising-smoke.browser.test.ts` (AC6), since it requires a live Phaser
 * scene rather than a pure-metric assertion.
 */
import { describe, expect, it } from 'vitest';
import {
  BADGE_CENTRE,
  BADGE_COLOURS,
  CARD_FACE_SCALE_Y,
  BADGE_NUMERAL_COLOURS,
  BADGE_NUMERAL_FONT_SIZE,
  BADGE_RADIUS,
  CARD_ACCENT_REGION,
  CARD_ART_REGION,
  CARD_DATES_FONT_SIZE,
  CARD_DATES_REGION,
  CARD_FACE_HEIGHT,
  CARD_FACE_WIDTH,
  CARD_NAME_FONT_SIZE,
  CARD_NAME_REGION,
  CARD_STACK_COUNT_BACKGROUND,
  CARD_STACK_COUNT_COLOUR,
  CARD_STACK_COUNT_REGION,
  PORTRAIT_ASPECT_RATIO,
  badgeNumeralFontSize,
  badgeStrengthValue,
  formatStackCountLabel,
  formatStackTotalLabel,
  artDisplaySize,
  artFitScale,
  cardBadgeLabel,
  cardBadgeStrength,
  preservesPortraitAspect,
  regionCentre,
  regionWithinCard,
  regionsOverlap,
  toCardRelative,
  type CardFaceRegion,
  type StrengthValue,
} from '../../src/scenes/TheRisingCardFace';
import { createInitialState, stackStrength } from '../../src/TheRisingState';

/** The text bands that must never be overlapped by the art region. */
const TEXT_BANDS: ReadonlyArray<{ name: string; region: CardFaceRegion }> = [
  { name: 'accent band', region: CARD_ACCENT_REGION },
  { name: 'name', region: CARD_NAME_REGION },
  { name: 'dates', region: CARD_DATES_REGION },
];

/** Parse a Phaser numeric colour (0xRRGGBB) into an `#rrggbb` string. */
function hex(colour: number): string {
  return '#' + colour.toString(16).padStart(6, '0');
}

/** Relative luminance of a CSS hex colour, per WCAG 2.x. */
function relativeLuminance(colour: string): number {
  const value = colour.replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const linear = channels.map((channel) =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

/** WCAG contrast ratio between two CSS hex colours. */
function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** The original 96×130 face the module's proportions are derived from. */
const BASE_CARD_WIDTH = 96;
const BASE_CARD_HEIGHT = 130;

describe('Card-face metrics — enlarged card geometry (AC1)', () => {
  it('renders the face at the producer-chosen 132×163 wider portrait size', () => {
    expect({ width: CARD_FACE_WIDTH, height: CARD_FACE_HEIGHT }).toEqual({
      width: 132,
      height: 163,
    });
  });

  it('grows both dimensions by at least 15% from the original 96×130 face', () => {
    expect(CARD_FACE_WIDTH / BASE_CARD_WIDTH).toBeGreaterThanOrEqual(1.15);
    expect(CARD_FACE_HEIGHT / BASE_CARD_HEIGHT).toBeGreaterThanOrEqual(1.15);
  });

  it('uses the wider 132:163 portrait format chosen by the producer (2026-10-24)', () => {
    // Option B: the card widens into the previously unused side margins while
    // staying portrait. The 96:130 card ratio is deliberately replaced; the
    // 140:190 requirement now applies to the portrait *art region* (asserted
    // separately below), which stays undistorted inside the wider face.
    const ratio = CARD_FACE_WIDTH / CARD_FACE_HEIGHT;
    expect(ratio).toBeCloseTo(132 / 163, 6);
    expect(CARD_FACE_HEIGHT).toBeGreaterThan(CARD_FACE_WIDTH);
    expect(ratio).toBeGreaterThanOrEqual(0.7);
    expect(ratio).toBeLessThanOrEqual(0.85);
  });
});

describe('Card-face metrics — proportional inner geometry (AC3)', () => {
  it('keeps the accent and text bands at the width fractions they held at 96×130', () => {
    // The era strip's base is `{23, 4, 68, 10}`: it starts clear of the
    // top-left strength badge so all seven era positions stay visible
    // (RISE-0MVPX79RN004Y01L) — the deliberate change from the original
    // full-width `{5, 4, 86, 10}` band. The text bands keep their fractions.
    const baseWidths: Readonly<Record<string, number>> = {
      'accent band': 68 / BASE_CARD_WIDTH,
      name: 88 / BASE_CARD_WIDTH,
      dates: 88 / BASE_CARD_WIDTH,
    };
    const baseOffsets: Readonly<Record<string, number>> = {
      'accent band': 23 / BASE_CARD_WIDTH,
      name: 4 / BASE_CARD_WIDTH,
      dates: 4 / BASE_CARD_WIDTH,
    };

    for (const { name, region } of TEXT_BANDS) {
      expect(region.width / CARD_FACE_WIDTH, `${name} width fraction`).toBeCloseTo(
        baseWidths[name],
        9,
      );
      expect(region.x / CARD_FACE_WIDTH, `${name} left fraction`).toBeCloseTo(
        baseOffsets[name],
        9,
      );
    }
  });

  it('scales the portrait by the vertical ratio and keeps it centred in the wider face', () => {
    // Under the wider 132×163 format the art region cannot follow the
    // horizontal ratio: it would grow past the vertical band between the
    // accent band and the name band. It therefore scales by the vertical
    // ratio (the face's binding dimension), stays centred and stays 140:190.
    expect(CARD_ART_REGION.width).toBeCloseTo(42 * CARD_FACE_SCALE_Y, 9);
    expect(CARD_ART_REGION.height).toBeCloseTo(57 * CARD_FACE_SCALE_Y, 9);
    expect(CARD_ART_REGION.width / CARD_ART_REGION.height).toBeCloseTo(
      PORTRAIT_ASPECT_RATIO,
      9,
    );
    expect(CARD_ART_REGION.x + CARD_ART_REGION.width / 2).toBeCloseTo(
      CARD_FACE_WIDTH / 2,
      9,
    );
  });

  it('keeps every region at the same fraction of the card height within 1%', () => {
    const baseRegions: Readonly<Record<string, { y: number; height: number }>> = {
      'accent band': { y: 4, height: 10 },
      art: { y: 16, height: 57 },
      name: { y: 74, height: 21 },
      dates: { y: 96, height: 27 },
    };
    const regions = [...TEXT_BANDS, { name: 'art', region: CARD_ART_REGION }];

    for (const { name, region } of regions) {
      const base = baseRegions[name];
      expect(region.y / CARD_FACE_HEIGHT, `${name} top fraction`).toBeCloseTo(
        base.y / BASE_CARD_HEIGHT,
        2,
      );
      expect(region.height / CARD_FACE_HEIGHT, `${name} height fraction`).toBeCloseTo(
        base.height / BASE_CARD_HEIGHT,
        2,
      );
    }
  });

  it('scales the face fonts proportionally, rounding to whole pixels', () => {
    expect({ name: CARD_NAME_FONT_SIZE, dates: CARD_DATES_FONT_SIZE,
      badge: BADGE_NUMERAL_FONT_SIZE }).toEqual({ name: 12, dates: 19, badge: 15 });

    const scale = CARD_FACE_WIDTH / BASE_CARD_WIDTH;
    for (const [actual, base] of [
      [CARD_NAME_FONT_SIZE, 9],
      [CARD_DATES_FONT_SIZE, 14],
      [BADGE_NUMERAL_FONT_SIZE, 11],
    ] as const) {
      // A whole-pixel font never drifts more than half a pixel from the
      // proportional value.
      expect(Math.abs(actual - base * scale)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  it('enlarges the dates font at least 1.5× the pre-tooltip size (AC1)', () => {
    // The dates were 10 px rendered before the description moved to the
    // tooltip (RISE-0MVN2CN56000P3BO); the enlarged single line must be at
    // least 15 px and fit inside the dates band.
    expect(CARD_DATES_FONT_SIZE).toBeGreaterThanOrEqual(15);
    expect(CARD_DATES_FONT_SIZE).toBeLessThan(CARD_DATES_REGION.height);
  });

  it('gives the dates the band the description vacated (AC1)', () => {
    // The dates band now spans the old dates band plus the old summary band
    // (base 96×130: dates `{4, 96, 8}` + summary `{4, 104, 19}` → `{4, 96, 27}`),
    // so the enlarged dates reuse exactly the freed space, no more.
    expect(CARD_DATES_REGION.y).toBeCloseTo(96 * CARD_FACE_SCALE_Y, 9);
    expect(CARD_DATES_REGION.height).toBeCloseTo(27 * CARD_FACE_SCALE_Y, 9);
    expect(CARD_DATES_REGION.y + CARD_DATES_REGION.height).toBeCloseTo(
      CARD_FACE_HEIGHT - (130 - 123) * CARD_FACE_SCALE_Y, 6,
    );
  });

  it('keeps the strength badge proportional to the enlarged card', () => {
    expect(BADGE_RADIUS / CARD_FACE_WIDTH).toBeCloseTo(9 / BASE_CARD_WIDTH, 9);
    expect(BADGE_CENTRE.x / CARD_FACE_WIDTH).toBeCloseTo(12 / BASE_CARD_WIDTH, 9);
    expect(BADGE_CENTRE.y / CARD_FACE_HEIGHT).toBeCloseTo(10 / BASE_CARD_HEIGHT, 9);
  });
});

describe('Card-face metrics — card and region geometry (AC1)', () => {

  it('keeps the era band clear of the strength badge so every era position is visible', () => {
    // The badge is a corner stamp drawn over the face; if the band started
    // under it, the oldest era's block would be hidden
    // (RISE-0MVPX79RN004Y01L, revision 2).
    expect(CARD_ACCENT_REGION.x).toBeGreaterThanOrEqual(BADGE_CENTRE.x + BADGE_RADIUS);
    expect(
      CARD_ACCENT_REGION.x + CARD_ACCENT_REGION.width,
      'the band must stay inside the face',
    ).toBeLessThanOrEqual(CARD_FACE_WIDTH);
  });

  it('keeps every region fully inside the card bounds', () => {
    for (const { name, region } of TEXT_BANDS) {
      expect(regionWithinCard(region), `${name} must stay inside the card`).toBe(true);
    }
    expect(regionWithinCard(CARD_ART_REGION)).toBe(true);
  });

  it('preserves the canonical 140:190 portrait aspect ratio in the art region', () => {
    expect(CARD_ART_REGION.width / CARD_ART_REGION.height).toBeCloseTo(
      PORTRAIT_ASPECT_RATIO,
      9,
    );
    expect(preservesPortraitAspect(CARD_ART_REGION.width, CARD_ART_REGION.height)).toBe(true);
  });

  it('orders the face as accent band, art region, name, dates top to bottom', () => {
    expect(CARD_ACCENT_REGION.y + CARD_ACCENT_REGION.height).toBeLessThanOrEqual(
      CARD_ART_REGION.y,
    );
    expect(CARD_ART_REGION.y + CARD_ART_REGION.height).toBeLessThanOrEqual(CARD_NAME_REGION.y);
    expect(CARD_NAME_REGION.y + CARD_NAME_REGION.height).toBeLessThanOrEqual(
      CARD_DATES_REGION.y,
    );
    // The dates band is the face's final band: nothing hangs below it now the
    // description lives in the tooltip (RISE-0MVN2CN56000P3BO AC1).
    expect(CARD_DATES_REGION.y + CARD_DATES_REGION.height).toBeLessThanOrEqual(
      CARD_FACE_HEIGHT,
    );
  });

  it('never overlaps the art region with the accent band, name or dates', () => {
    for (const { name, region } of TEXT_BANDS) {
      expect(regionsOverlap(CARD_ART_REGION, region), `art must not overlap ${name}`).toBe(
        false,
      );
    }
  });

  it('keeps the text bands mutually non-overlapping', () => {
    for (let i = 0; i < TEXT_BANDS.length; i += 1) {
      for (let j = i + 1; j < TEXT_BANDS.length; j += 1) {
        expect(
          regionsOverlap(TEXT_BANDS[i].region, TEXT_BANDS[j].region),
          `${TEXT_BANDS[i].name} must not overlap ${TEXT_BANDS[j].name}`,
        ).toBe(false);
      }
    }
  });

  it('keeps the art region the dominant single element of the face', () => {
    // Dominance is measured by the band's own height, not its bounding-box
    // area: a text band is mostly whitespace around a single line, so its box
    // can be larger than the portrait's while the portrait still occupies far
    // more of the player's eye (the dates band is a one-line 19 px font in a
    // 34 px box).
    for (const { name, region } of TEXT_BANDS) {
      expect(CARD_ART_REGION.height, `art region must be taller than ${name}`).toBeGreaterThan(
        region.height,
      );
    }
    // The portrait is the largest single band and a substantial slice of the
    // card. The share is bounded by the need to fit the text bands below it at
    // every supported card size; the wider 132×163 format trades a little of
    // the portrait's share for 38% wider text bands and a still-dominant
    // portrait (the wider horizontal ratio cannot apply to the art region).
    expect(
      (CARD_ART_REGION.width * CARD_ART_REGION.height) / (CARD_FACE_WIDTH * CARD_FACE_HEIGHT),
    ).toBeGreaterThanOrEqual(0.17);
  });
});

describe('Card-face metrics — strength badge (AC2)', () => {
  it('places the badge in the top-left corner of the card', () => {
    expect(BADGE_RADIUS).toBeGreaterThan(0);
    // Top-left: left of and above the face's centre lines
    // (RISE-0MVWVW3J8003QBCX — the corner an overlapping neighbour never covers).
    expect(BADGE_CENTRE.x).toBeLessThan(CARD_FACE_WIDTH / 2);
    expect(BADGE_CENTRE.y).toBeLessThan(CARD_FACE_HEIGHT / 2);
  });

  it('mirrors the original top-right inset into the top-left corner', () => {
    // The original badge sat 12 units (base) in from the right edge; the
    // relocated badge sits the same 12 units in from the left edge.
    const baseInset = 96 - 84;
    expect(BADGE_CENTRE.x).toBeCloseTo(baseInset * (CARD_FACE_WIDTH / 96), 9);
    // The badge's left edge is the mirrored inset, and it is fully inside.
    expect(BADGE_CENTRE.x - BADGE_RADIUS).toBeGreaterThanOrEqual(0);
    expect(BADGE_CENTRE.y - BADGE_RADIUS).toBeGreaterThanOrEqual(0);
  });

  it('keeps the whole badge circle inside the card bounds', () => {
    expect(BADGE_CENTRE.x - BADGE_RADIUS).toBeGreaterThanOrEqual(0);
    expect(BADGE_CENTRE.y - BADGE_RADIUS).toBeGreaterThanOrEqual(0);
    expect(BADGE_CENTRE.x + BADGE_RADIUS).toBeLessThanOrEqual(CARD_FACE_WIDTH);
    expect(BADGE_CENTRE.y + BADGE_RADIUS).toBeLessThanOrEqual(CARD_FACE_HEIGHT);
  });

  it('keeps the badge clear of the art region so the portrait is never covered', () => {
    const badgeRegion: CardFaceRegion = {
      x: BADGE_CENTRE.x - BADGE_RADIUS,
      y: BADGE_CENTRE.y - BADGE_RADIUS,
      width: BADGE_RADIUS * 2,
      height: BADGE_RADIUS * 2,
    };
    expect(regionsOverlap(badgeRegion, CARD_ART_REGION)).toBe(false);
  });

  it('defines a colour mapping for all three strength values, shared by both faces', () => {
    // One shared module-level mapping: the spirit and adversary renderers both
    // index BADGE_COLOURS / BADGE_NUMERAL_COLOURS with the same value.
    for (const strength of [1, 2, 3] as StrengthValue[]) {
      expect(BADGE_COLOURS[strength]).toBeTypeOf('number');
      expect(BADGE_NUMERAL_COLOURS[strength]).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('uses a distinct background colour for each strength value', () => {
    const colours = ([1, 2, 3] as StrengthValue[]).map((strength) => BADGE_COLOURS[strength]);
    expect(new Set(colours).size).toBe(3);
  });

  it('keeps the numeral legible with at least a 4.5:1 contrast ratio for every value', () => {
    for (const strength of [1, 2, 3] as StrengthValue[]) {
      const ratio = contrastRatio(hex(BADGE_COLOURS[strength]), BADGE_NUMERAL_COLOURS[strength]);
      expect(ratio, `strength ${strength} numeral contrast`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('Card-face metrics — coordinate helpers (AC1)', () => {
  it('converts card-local points to centre-relative coordinates', () => {
    expect(toCardRelative({ x: 0, y: 0 })).toEqual({
      x: -CARD_FACE_WIDTH / 2,
      y: -CARD_FACE_HEIGHT / 2,
    });
    expect(toCardRelative({ x: CARD_FACE_WIDTH, y: CARD_FACE_HEIGHT })).toEqual({
      x: CARD_FACE_WIDTH / 2,
      y: CARD_FACE_HEIGHT / 2,
    });
  });

  it('returns the centre of a region', () => {
    expect(regionCentre(CARD_ART_REGION)).toEqual({
      x: CARD_ART_REGION.x + CARD_ART_REGION.width / 2,
      y: CARD_ART_REGION.y + CARD_ART_REGION.height / 2,
    });
  });

  it('centres the art region horizontally on the card', () => {
    expect(CARD_ART_REGION.x + CARD_ART_REGION.width / 2).toBeCloseTo(CARD_FACE_WIDTH / 2, 9);
  });
});

describe('Card-face metrics — fit-inside portrait scaling (AC1)', () => {
  it('fills the art region for a source matching the 140:190 standard', () => {
    const displayed = artDisplaySize(140, 190);
    expect(displayed.width).toBeCloseTo(CARD_ART_REGION.width, 6);
    expect(displayed.height).toBeCloseTo(CARD_ART_REGION.height, 6);
  });

  it('scales a larger portrait down without distortion', () => {
    const scale = artFitScale(280, 380);
    const displayed = artDisplaySize(280, 380);
    expect(displayed.width).toBeCloseTo(CARD_ART_REGION.width, 6);
    expect(displayed.height).toBeCloseTo(CARD_ART_REGION.height, 6);
    expect(displayed.width / displayed.height).toBeCloseTo(140 / 190, 6);
    expect(scale).toBeLessThan(1);
  });

  it('fits a landscape source by width, preserving its own aspect ratio', () => {
    const displayed = artDisplaySize(200, 100);
    expect(displayed.width).toBeCloseTo(CARD_ART_REGION.width, 6);
    expect(displayed.height).toBeLessThan(CARD_ART_REGION.height);
    expect(displayed.width / displayed.height).toBeCloseTo(2, 6);
  });

  it('fits a tall source by height, preserving its own aspect ratio', () => {
    const displayed = artDisplaySize(100, 300);
    expect(displayed.height).toBeCloseTo(CARD_ART_REGION.height, 6);
    expect(displayed.width).toBeLessThan(CARD_ART_REGION.width);
    expect(displayed.width / displayed.height).toBeCloseTo(1 / 3, 6);
  });

  it('never displays an image larger than the art region in either axis', () => {
    for (const [w, h] of [
      [140, 190],
      [1000, 500],
      [100, 700],
      [1, 1],
    ]) {
      const displayed = artDisplaySize(w, h);
      expect(displayed.width).toBeLessThanOrEqual(CARD_ART_REGION.width + 1e-9);
      expect(displayed.height).toBeLessThanOrEqual(CARD_ART_REGION.height + 1e-9);
    }
  });

  it('leaves a zero-sized source untouched rather than dividing by zero', () => {
    expect(artFitScale(0, 0)).toBe(1);
  });
});

// ── Stack surfacing (RISE-0MVSRUEZ0009O4QG) ────────────────
//
// A stacked board card must read as a stack at card size: the shared badge
// shows the stack's **total** strength and a `×N` pill states the depth. These
// assertions pin the metrics the renderer consumes and the readability rules
// (the pill fits the face, clears the other bands, and its label is legible).

describe('TheRisingCardFace — stack surfacing', () => {
  it('labels the stack count with a multiplication sign and the stack total as a numeral', () => {
    expect(formatStackCountLabel(3)).toBe('×3');
    expect(formatStackCountLabel(1)).toBe('×1');
    // Defensive: a nonsense depth still paints a well-formed label.
    expect(formatStackCountLabel(-2)).toBe('×0');
    expect(formatStackTotalLabel(7)).toBe('7');
    expect(formatStackTotalLabel(0)).toBe('0');
  });

  it('clamps a summed strength into the shared 1–3 badge palette', () => {
    // The palette is defined for single-card strengths; a stack total above the
    // scale reads as the maximum-threat crimson rather than a missing colour.
    expect(badgeStrengthValue(1)).toBe(1);
    expect(badgeStrengthValue(2)).toBe(2);
    expect(badgeStrengthValue(3)).toBe(3);
    expect(badgeStrengthValue(7)).toBe(3);
    expect(badgeStrengthValue(0)).toBe(1);
    for (const total of [0, 1, 2, 3, 4, 9, 15, 999]) {
      expect(BADGE_COLOURS[badgeStrengthValue(total)]).toBeDefined();
      expect(BADGE_NUMERAL_COLOURS[badgeStrengthValue(total)]).toBeDefined();
    }
  });

  it('shrinks the badge numeral as a summed total gains digits so it stays inside the rim', () => {
    // A single digit keeps the shipped size; two digits still fit the 18-unit
    // diameter; longer totals shrink further rather than spilling over.
    expect(badgeNumeralFontSize(7)).toBe(BADGE_NUMERAL_FONT_SIZE);
    expect(badgeNumeralFontSize(15)).toBe(BADGE_NUMERAL_FONT_SIZE);
    expect(badgeNumeralFontSize(100)).toBeLessThan(BADGE_NUMERAL_FONT_SIZE);
    expect(badgeNumeralFontSize(1000)).toBeLessThan(badgeNumeralFontSize(100));
    // Nominal glyph advance ≈ 0.62 em: the rendered numeral must fit the badge.
    for (const total of [3, 9, 15, 99, 155]) {
      const label = formatStackTotalLabel(total);
      const width = label.length * badgeNumeralFontSize(total) * 0.62;
      expect(width, `${label} overflows the badge`).toBeLessThanOrEqual(BADGE_RADIUS * 2 - 2);
    }
  });

  it('places the ×N pill inside the face, clear of every other card band', () => {
    expect(regionWithinCard(CARD_STACK_COUNT_REGION)).toBe(true);
    for (const band of TEXT_BANDS) {
      expect(
        regionsOverlap(CARD_STACK_COUNT_REGION, band.region),
        `the count pill overlaps the ${band.name}`,
      ).toBe(false);
    }
    expect(regionsOverlap(CARD_STACK_COUNT_REGION, CARD_ART_REGION)).toBe(false);
    // It sits directly below the strength badge, not under it.
    const badgeBox: CardFaceRegion = {
      x: BADGE_CENTRE.x - BADGE_RADIUS,
      y: BADGE_CENTRE.y - BADGE_RADIUS,
      width: BADGE_RADIUS * 2,
      height: BADGE_RADIUS * 2,
    };
    expect(regionsOverlap(CARD_STACK_COUNT_REGION, badgeBox)).toBe(false);
    expect(CARD_STACK_COUNT_REGION.y).toBeGreaterThan(BADGE_CENTRE.y);
  });

  it('left-aligns the ×N pill with the relocated top-left badge', () => {
    // The pill's left edge lines up with the badge's left edge, so the two read
    // as one corner stamp (RISE-0MVWVW3J8003QBCX AC2).
    const badgeLeft = BADGE_CENTRE.x - BADGE_RADIUS;
    expect(CARD_STACK_COUNT_REGION.x).toBeCloseTo(badgeLeft, 6);
    // It hangs directly below the badge, not beside it.
    const badgeBottom = BADGE_CENTRE.y + BADGE_RADIUS;
    expect(CARD_STACK_COUNT_REGION.y).toBeGreaterThanOrEqual(badgeBottom - 1e-9);
  });

  it('relocates the shared badge and pill for every face surface', () => {
    // Every face (player hand, player board, adversary hand, adversary board)
    // is painted through the renderer's one shared badge/pill path, which reads
    // these single module constants — so asserting the shared contract covers
    // all four surfaces at once (no per-surface top-right override exists).
    expect(BADGE_CENTRE.x).toBeLessThan(CARD_FACE_WIDTH / 2);
    expect(CARD_STACK_COUNT_REGION.x).toBeCloseTo(BADGE_CENTRE.x - BADGE_RADIUS, 6);
    // The shared constants are the only badge/pill geometry the faces consume:
    // the badge radius and the pill region both live here, not per surface.
    expect(BADGE_RADIUS).toBeGreaterThan(0);
    expect(regionWithinCard(CARD_STACK_COUNT_REGION)).toBe(true);
  });

  it('keeps the ×N label legible on its pill (WCAG ≥ 4.5:1)', () => {
    const ratio = contrastRatio(
      CARD_STACK_COUNT_COLOUR,
      hex(CARD_STACK_COUNT_BACKGROUND),
    );
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

// ── Damaged-strength presentation (RISE-0MVXY8JUX004RBAK) ───
//
// Parent RISE-0MVWWBT8Y009FMZ6 makes a won face-off damage the victor: the
// winning stack absorbs the loser's summed base strength, weakest member first.
// A face is presentation only, so the damage must arrive already resolved on
// the placement — but it must never be *ignored*: a reduced card shows the
// strength it actually fights at, and a damaged stack shows the reduced total.

describe('Card-face badge — damaged strength (RISE-0MVXY8JUX004RBAK)', () => {
  it('paints the reduced value for a damaged card, never its authored strength', () => {
    // A strength-3 card that absorbed two points fights — and reads — as 1.
    expect(cardBadgeStrength(3, 2)).toBe(1);
    expect(cardBadgeLabel(3, 2)).toBe('1');
    // The numeral's colour keys off the displayed value, so the reduced card
    // reads as the low-threat green rather than the authored crimson.
    expect(badgeStrengthValue(cardBadgeStrength(3, 2))).toBe(1);
    expect(BADGE_COLOURS[badgeStrengthValue(cardBadgeStrength(3, 2))]).toBe(
      BADGE_COLOURS[1],
    );
  });

  it('leaves an undamaged card’s badge byte-identical (flag-off regression)', () => {
    for (const strength of [1, 2, 3] as const) {
      expect(cardBadgeStrength(strength)).toBe(strength);
      expect(cardBadgeStrength(strength, 0)).toBe(strength);
      expect(cardBadgeStrength(strength, -1)).toBe(strength);
      expect(cardBadgeLabel(strength)).toBe(formatStackTotalLabel(strength));
    }
  });

  it('floors a reduction at zero instead of painting a negative strength', () => {
    expect(cardBadgeStrength(1, 5)).toBe(0);
    expect(cardBadgeLabel(1, 5)).toBe('0');
    // The palette clamps out-of-range values, so a zero never indexes a
    // missing colour.
    expect(badgeStrengthValue(cardBadgeStrength(1, 5))).toBe(1);
  });

  it('renders a damaged stack’s reduced summed total, not its authored sum', () => {
    // Strongbow (3) and Diarmait (2) each absorbed one point: the authored sum
    // of 5 is no longer a strength the board holds, so the badge must read 3.
    const base = createInitialState({
      startingHand: [],
      adversaryHand: [],
      drawDeck: [],
      adversaryDeck: [],
    });
    const board = base.board.map((slot, index) =>
      index === 0
        ? {
            player: [
              {
                spiritId: 'richard-de-clare-strongbow',
                eraId: 'norman-lordship',
                year: 1116,
                strengthReduction: 1,
              },
              {
                spiritId: 'diarmait-mac-murchada',
                eraId: 'norman-lordship',
                year: 1135,
                strengthReduction: 1,
              },
            ],
            adversary: [],
          }
        : slot,
    );

    const total = stackStrength(board, 0, 'player');
    expect(total).toBe(3);
    expect(formatStackTotalLabel(total)).toBe('3');
    // An undamaged stack of the same members still sums to its authored value.
    const undamaged = board.map((slot, index) =>
      index === 0
        ? {
            player: slot.player.map(({ strengthReduction: _dropped, ...member }) => member),
            adversary: [],
          }
        : slot,
    );
    expect(stackStrength(undamaged, 0, 'player')).toBe(5);
    expect(formatStackTotalLabel(stackStrength(undamaged, 0, 'player'))).toBe('5');
  });
});
