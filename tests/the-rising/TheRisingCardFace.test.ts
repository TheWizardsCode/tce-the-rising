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
  PORTRAIT_ASPECT_RATIO,
  badgeStrengthValue,
  formatStackCountLabel,
  formatStrengthLabel,
  artDisplaySize,
  artFitScale,
  cardBadgeLabel,
  cardBadgeStrength,
  strengthBadgeRepaint,
  preservesPortraitAspect,
  regionCentre,
  regionWithinCard,
  regionsOverlap,
  toCardRelative,
  CARD_MOMENT_DUAL_ART_REGIONS,
  CARD_MOMENT_SINGLE_ART_REGION,
  CARD_MOMENT_TEXT_REGION,
  MOMENT_BUBBLE_FONT_SIZE,
  MOMENT_BUBBLE_RADIUS,
  MOMENT_MINUS_SIGN,
  MOMENT_VALUE_BADGE_REGION,
  fitScaleWithinRegion,
  formatSignedMomentValue,
  momentBubbleCentre,
  momentBubbleLabel,
  momentBubbleRegion,
  momentBadgeLabel,
  momentFaceText,
  momentParticipantArtRegions,
  momentParticipantValueLabel,
  momentSideValueAnchor,
  momentValuePhrase,
  type CardFaceRegion,
  type MomentValueFace,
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

// ── Own-strength badges (RISE-0MW122SOF006HFB7) ────────────
//
// Reversal of the summed card-face presentation (RISE-0MVSRUEZ0009O4QG): every
// card face in a board stack — the top card included — badges its **own**
// effective strength, and no `×N` count pill is painted on a face. The stack's
// summed total stays a rules value surfaced by the tooltip summary and the
// face-off panel, so these assertions pin the badge numeral and its readability
// and keep the surviving panel label.

describe('TheRisingCardFace — own-strength badges (RISE-0MW122SOF006HFB7)', () => {
  it('formats a badge numeral from one card’s own strength', () => {
    // Every face displays a single card's strength, so the numeral is always a
    // single digit; a defensive non-positive value still renders well-formed.
    for (const strength of [1, 2, 3] as const) {
      expect(formatStrengthLabel(strength)).toBe(String(strength));
    }
    expect(formatStrengthLabel(0)).toBe('0');
    // …and the shared badge helper renders the same numeral for a face.
    expect(cardBadgeLabel(2)).toBe('2');
    expect(cardBadgeLabel(2, 1)).toBe('1');
  });

  it('keeps every paintable badge numeral inside the badge rim at the shared size', () => {
    // Nominal glyph advance ≈ 0.62 em: each value a face can paint — 0–3, the
    // attrition-reduced range included — must fit the 18-unit badge diameter.
    for (const strength of [0, 1, 2, 3]) {
      const label = formatStrengthLabel(strength);
      expect(label).toHaveLength(1);
      const width = label.length * BADGE_NUMERAL_FONT_SIZE * 0.62;
      expect(width, `${label} overflows the badge`).toBeLessThanOrEqual(
        BADGE_RADIUS * 2 - 2,
      );
    }
  });

  it('keys the badge palette off the 1–3 single-card scale', () => {
    expect(badgeStrengthValue(1)).toBe(1);
    expect(badgeStrengthValue(2)).toBe(2);
    expect(badgeStrengthValue(3)).toBe(3);
    // A defensive out-of-scale value still resolves to a painted colour.
    expect(badgeStrengthValue(0)).toBe(1);
    expect(badgeStrengthValue(7)).toBe(3);
    for (const value of [0, 1, 2, 3]) {
      expect(BADGE_COLOURS[badgeStrengthValue(value)]).toBeDefined();
      expect(BADGE_NUMERAL_COLOURS[badgeStrengthValue(value)]).toBeDefined();
    }
  });

  it('keeps the ×N count label for the face-off panel’s per-side counts', () => {
    // The panel still states how many cards make a side's total, so the label
    // survives the card-face pill's removal; a nonsense depth stays well-formed.
    expect(formatStackCountLabel(3)).toBe('×3');
    expect(formatStackCountLabel(1)).toBe('×1');
    expect(formatStackCountLabel(-2)).toBe('×0');
  });
});

// ── Damaged-strength presentation (RISE-0MVXY8JUX004RBAK) ───
//
// Parent RISE-0MVWWBT8Y009FMZ6 makes a won face-off damage the victor: the
// winning stack absorbs the loser's summed base strength, weakest member first.
// A face is presentation only, so the damage must arrive already resolved on
// the placement — but it must never be *ignored*: a reduced card shows the
// strength it actually fights at, and a damaged stack's summed total (read by
// the face-off panel and the tooltip) sums the reduced values.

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
      expect(cardBadgeLabel(strength)).toBe(formatStrengthLabel(strength));
    }
  });

  it('floors a reduction at zero instead of painting a negative strength', () => {
    expect(cardBadgeStrength(1, 5)).toBe(0);
    expect(cardBadgeLabel(1, 5)).toBe('0');
    // The palette clamps out-of-range values, so a zero never indexes a
    // missing colour.
    expect(badgeStrengthValue(cardBadgeStrength(1, 5))).toBe(1);
  });

  it('sums a damaged stack’s reduced values, not its authored total', () => {
    // Strongbow (3) and Diarmait (2) each absorbed one point: the authored sum
    // of 5 is no longer a strength the board holds, so the stack total the
    // face-off panel and the tooltip report must read 3 — and each card face
    // badges its own reduced value (2 and 1) rather than that total
    // (RISE-0MW122SOF006HFB7 AC1, AC6).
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
    // Every member's own face still badges its own reduced strength.
    expect(cardBadgeLabel(3, 1)).toBe('2');
    expect(cardBadgeLabel(2, 1)).toBe('1');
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
  });
});

// ── Mid-animation badge repaint (RISE-0MWBX02H2005S77V, parent AC3/AC4) ───
//
// A face-off duel exchange reduces a card's displayed strength mid-animation.
// `strengthBadgeRepaint` derives the truthful value the badge should paint: the
// authored strength through the shared `cardBadgeStrength` helper, with the
// implied reduction floored at zero. Only reductions the rules really produced
// are shown — the truthful-display constraint.

describe('strengthBadgeRepaint (RISE-0MWBX02H2005S77V AC3/AC4)', () => {
  it('paints the requested reduced value truthfully', () => {
    const repaint = strengthBadgeRepaint(3, 1);
    expect(repaint.displayed).toBe(1);
    expect(repaint.strengthReduction).toBe(2);
    expect(repaint.damaged).toBe(true);
  });

  it('derives the displayed value through cardBadgeStrength (no invented chip)', () => {
    for (const authored of [1, 2, 3] as const) {
      for (let requested = 0; requested <= authored; requested += 1) {
        const repaint = strengthBadgeRepaint(authored, requested);
        // The displayed value is exactly what the shared helper paints for the
        // same reduction — the duel can never disagree with the face.
        expect(repaint.displayed).toBe(
          cardBadgeStrength(authored, repaint.strengthReduction),
        );
        expect(repaint.displayed).toBe(requested);
      }
    }
  });

  it('marks a real reduction as damaged so the badge gains its stroke', () => {
    expect(strengthBadgeRepaint(3, 3).damaged).toBe(false);
    expect(strengthBadgeRepaint(3, 2).damaged).toBe(true);
    expect(strengthBadgeRepaint(2, 0).damaged).toBe(true);
  });

  it('never advertises more than the authored strength (clamps upward requests)', () => {
    // A request above the authored value is not a real reduction; the badge
    // keeps the authored strength rather than inventing a bigger one.
    const repaint = strengthBadgeRepaint(2, 5);
    expect(repaint.strengthReduction).toBe(0);
    expect(repaint.displayed).toBe(2);
    expect(repaint.damaged).toBe(false);
  });

  it('floors the reduction at zero and paints a well-formed zero at strength 0', () => {
    const repaint = strengthBadgeRepaint(1, 0);
    expect(repaint.displayed).toBe(0);
    expect(formatStrengthLabel(repaint.displayed)).toBe('0');
  });

  it('an unchanged request is a no-op repaint (displayed equals authored)', () => {
    for (const authored of [1, 2, 3] as const) {
      const repaint = strengthBadgeRepaint(authored, authored);
      expect(repaint.displayed).toBe(authored);
      expect(repaint.strengthReduction).toBe(0);
      expect(repaint.damaged).toBe(false);
    }
  });
});

/**
 * Moment-card face metrics and signed-value formatting
 * (RISE-0MWJ74HD700475S1 AC1, AC2, AC4).
 *
 * The moment face is defined in the same renderer-free module as the figure
 * face, so its geometry and its one signed-value formatter are asserted without
 * Phaser. These tests pin:
 *
 *   - every moment region (participant art, name, moment text, value badge)
 *     lies inside the 132×163 card and no two overlap, for both single- and
 *     two-person compositions (AC1);
 *   - each participant art region preserves the canonical 140:190 portrait
 *     aspect ratio (AC1, AC4);
 *   - the shared signed-value formatter renders `+N` and the U+2212 `−N`, and
 *     feeds the badge, the moment text and the tooltip phrase so they can never
 *     disagree (AC2);
 *   - a two-person moment attaches `+N` to the spirit side and `−N` to the
 *     adversary side (AC4).
 */
describe('moment card face metrics and value formatting (RISE-0MWJ74HD700475S1)', () => {
  const SINGLE_REGIONS: ReadonlyArray<{ name: string; region: CardFaceRegion }> = [
    { name: 'single participant art', region: CARD_MOMENT_SINGLE_ART_REGION },
    { name: 'name', region: CARD_NAME_REGION },
    { name: 'moment text', region: CARD_MOMENT_TEXT_REGION },
    { name: 'value badge', region: MOMENT_VALUE_BADGE_REGION },
  ];

  const DUAL_REGIONS: ReadonlyArray<{ name: string; region: CardFaceRegion }> = [
    { name: 'left participant art', region: CARD_MOMENT_DUAL_ART_REGIONS[0] },
    { name: 'right participant art', region: CARD_MOMENT_DUAL_ART_REGIONS[1] },
    { name: 'name', region: CARD_NAME_REGION },
    { name: 'moment text', region: CARD_MOMENT_TEXT_REGION },
    { name: 'value badge', region: MOMENT_VALUE_BADGE_REGION },
  ];

  for (const [label, regions] of [
    ['single-person', SINGLE_REGIONS],
    ['two-person', DUAL_REGIONS],
  ] as const) {
    it(`${label} moment regions lie inside the 132x163 card`, () => {
      for (const { name, region } of regions) {
        expect(regionWithinCard(region), `${name} escapes the card`).toBe(true);
      }
    });

    it(`${label} moment regions never overlap`, () => {
      for (let i = 0; i < regions.length; i += 1) {
        for (let j = i + 1; j < regions.length; j += 1) {
          expect(
            regionsOverlap(regions[i].region, regions[j].region),
            `${regions[i].name} overlaps ${regions[j].name}`,
          ).toBe(false);
        }
      }
    });
  }

  it('participant art regions preserve the 140:190 portrait aspect', () => {
    expect(
      preservesPortraitAspect(
        CARD_MOMENT_SINGLE_ART_REGION.width,
        CARD_MOMENT_SINGLE_ART_REGION.height,
      ),
    ).toBe(true);
    for (const region of CARD_MOMENT_DUAL_ART_REGIONS) {
      expect(preservesPortraitAspect(region.width, region.height)).toBe(true);
    }
  });

  it('selects one art region for one participant and two for two', () => {
    expect(momentParticipantArtRegions(1)).toEqual([CARD_MOMENT_SINGLE_ART_REGION]);
    expect(momentParticipantArtRegions(2)).toEqual([...CARD_MOMENT_DUAL_ART_REGIONS]);
  });

  it('puts the moment text in the band a figure spends on dates (no dates band)', () => {
    expect(CARD_MOMENT_TEXT_REGION).toEqual(CARD_DATES_REGION);
  });

  it('badges the value in the same top-left corner stamp as the figure strength badge', () => {
    expect(MOMENT_VALUE_BADGE_REGION).toEqual({
      x: BADGE_CENTRE.x - BADGE_RADIUS,
      y: BADGE_CENTRE.y - BADGE_RADIUS,
      width: BADGE_RADIUS * 2,
      height: BADGE_RADIUS * 2,
    });
  });

  it('formats a signed value with a plus or the U+2212 minus sign', () => {
    expect(formatSignedMomentValue(1)).toBe('+1');
    expect(formatSignedMomentValue(2)).toBe('+2');
    expect(formatSignedMomentValue(1, true)).toBe(`${MOMENT_MINUS_SIGN}1`);
    expect(formatSignedMomentValue(1, true)).not.toContain('-');
    // Defensive: a malformed value still renders a well-formed numeral.
    expect(formatSignedMomentValue(Number.NaN)).toBe('+0');
  });

  it('badges a single-person moment positively and a two-person moment as a fork', () => {
    // The badge is side-neutral: a ±N fork reads the same on either deck side.
    expect(momentBadgeLabel({ value: 1, polarity: 'single', side: 'spirit' })).toBe('+1');
    expect(momentBadgeLabel({ value: 2, polarity: 'single', side: 'adversary' })).toBe('+2');
    expect(momentBadgeLabel({ value: 1, polarity: 'two-person', side: 'spirit' })).toBe('±1');
    expect(momentBadgeLabel({ value: 1, polarity: 'two-person', side: 'adversary' })).toBe('±1');
    // A concession moment lifts allies and shaves adversaries on the slot, so it
    // badges the same ±N fork.
    expect(momentBadgeLabel({ value: 1, polarity: 'concession', side: 'spirit' })).toBe('±1');
    expect(momentBadgeLabel({ value: 2, polarity: 'concession', side: 'spirit' })).toBe('±2');
  });

  it('labels each participant from the card’s own side — key figure doubled, named enemy reduced', () => {
    // A spirit card doubles its spirit key figure and reduces its adversary
    // named enemy by the authored value.
    const spiritCard: MomentValueFace = { value: 1, polarity: 'two-person', side: 'spirit' };
    expect(momentParticipantValueLabel(spiritCard, 'spirit')).toBe('\u00d72');
    expect(momentParticipantValueLabel(spiritCard, 'adversary')).toBe(`${MOMENT_MINUS_SIGN}1`);
    // An adversary two-person card mirrors the reading (RISE-0MXSTT9P7006MGNO).
    const adversaryCard: MomentValueFace = { value: 2, polarity: 'two-person', side: 'adversary' };
    expect(momentParticipantValueLabel(adversaryCard, 'adversary')).toBe('\u00d72');
    expect(momentParticipantValueLabel(adversaryCard, 'spirit')).toBe(`${MOMENT_MINUS_SIGN}2`);
    // A single-person moment stays positive-only on either side.
    const singleSpirit: MomentValueFace = { value: 1, polarity: 'single', side: 'spirit' };
    const singleAdversary: MomentValueFace = { value: 1, polarity: 'single', side: 'adversary' };
    expect(momentParticipantValueLabel(singleSpirit, 'adversary')).toBe('+1');
    expect(momentParticipantValueLabel(singleAdversary, 'spirit')).toBe('+1');
  });

  it('writes the value into the moment text from the same formatter as the badge', () => {
    const single: MomentValueFace & { text: string } = {
      value: 1,
      polarity: 'single',
      side: 'spirit',
      text: 'A moment happened.',
    };
    expect(momentFaceText(single)).toBe('+1 strength — A moment happened.');
    expect(momentValuePhrase(single)).toBe('+1 strength');
    expect(momentBadgeLabel(single)).toBe('+1');

    const two: MomentValueFace & { text: string } = {
      value: 2,
      polarity: 'two-person',
      side: 'spirit',
      text: 'A meeting happened.',
    };
    expect(momentFaceText(two)).toBe(
      `allies +2 / key figure spirit doubled / named enemy adversary ${MOMENT_MINUS_SIGN}2 — A meeting happened.`,
    );
    expect(momentValuePhrase(two)).toBe(
      `allies +2 / key figure spirit doubled / named enemy adversary ${MOMENT_MINUS_SIGN}2`,
    );
    expect(momentBadgeLabel(two)).toBe('±2');

    // An adversary two-person card mirrors the phrase (RISE-0MXSTT9P7006MGNO
    // AC1); the badge stays the side-neutral ±N fork.
    const mirrored: MomentValueFace & { text: string } = {
      value: 2,
      polarity: 'two-person',
      side: 'adversary',
      text: 'A meeting happened.',
    };
    expect(momentFaceText(mirrored)).toBe(
      `allies +2 / key figure adversary doubled / named enemy spirit ${MOMENT_MINUS_SIGN}2 — A meeting happened.`,
    );
    expect(momentValuePhrase(mirrored)).toBe(
      `allies +2 / key figure adversary doubled / named enemy spirit ${MOMENT_MINUS_SIGN}2`,
    );
    expect(momentBadgeLabel(mirrored)).toBe('±2');
  });

  it('reads a concession moment as +N on allied spirits and −N on adversaries (no ×2)', () => {
    const concession: MomentValueFace & { text: string } = {
      value: 1,
      polarity: 'concession',
      side: 'spirit',
      text: 'A change of heart happened.',
    };
    expect(momentParticipantValueLabel(concession, 'spirit')).toBe('+1');
    expect(momentParticipantValueLabel(concession, 'adversary')).toBe(`${MOMENT_MINUS_SIGN}1`);
    expect(momentValuePhrase(concession)).toBe(
      `allies +1 / adversaries ${MOMENT_MINUS_SIGN}1 on the slot`,
    );
    expect(momentFaceText(concession)).toBe(
      `allies +1 / adversaries ${MOMENT_MINUS_SIGN}1 on the slot — A change of heart happened.`,
    );
    expect(momentBadgeLabel(concession)).toBe('±1');
  });

  it('fits a portrait inside each split region without distortion', () => {
    for (const region of CARD_MOMENT_DUAL_ART_REGIONS) {
      const scale = fitScaleWithinRegion(region, 140, 190);
      expect(140 * scale).toBeLessThanOrEqual(region.width + 1e-9);
      expect(190 * scale).toBeLessThanOrEqual(region.height + 1e-9);
    }
  });

  it('anchors each two-person value label at the foot of its own portrait', () => {
    const [left, right] = CARD_MOMENT_DUAL_ART_REGIONS;
    const leftAnchor = momentSideValueAnchor(left);
    const rightAnchor = momentSideValueAnchor(right);
    expect(leftAnchor.x).toBeCloseTo(left.x + left.width / 2, 6);
    expect(leftAnchor.y).toBeCloseTo(left.y + left.height - 2, 6);
    expect(rightAnchor.x).toBeGreaterThan(leftAnchor.x);
  });
});

// ── Board-figure moment bonus icon (RISE-0MX2DW63R0026YEP, formerly the
//    moment bubble RISE-0MXN08L9B000GJVM AC1/AC3/AC5) ──────────────────────
//
// A board figure lifted by a slot-bound moment paints a second, smaller bubble
// directly below its main strength badge, showing the moment's contributed
// value for that specific character. These specs pin the label formatter, the
// geometry (containment and non-overlap with everything else on the face,
// including the adjacent rather than replacing placement beside the badge) and
// the indexed multi-bubble layout, all renderer-free.

describe('Board-figure moment bubble metrics (RISE-0MXN08L9B000GJVM)', () => {
  const BADGE_REGION: CardFaceRegion = MOMENT_VALUE_BADGE_REGION;

  /** Every obstacle the bubble column must clear on the figure face. */
  const OBSTACLES: ReadonlyArray<{ name: string; region: CardFaceRegion }> = [
    { name: 'main strength badge', region: BADGE_REGION },
    { name: 'era band', region: CARD_ACCENT_REGION },
    { name: 'portrait region', region: CARD_ART_REGION },
    { name: 'name band', region: CARD_NAME_REGION },
    { name: 'dates band', region: CARD_DATES_REGION },
  ];

  it('formats the signed value with the shared formatter (AC1)', () => {
    expect(momentBubbleLabel(1)).toBe('+1');
    expect(momentBubbleLabel(2)).toBe('+2');
    expect(momentBubbleLabel(-1)).toBe(`${MOMENT_MINUS_SIGN}1`);
    expect(momentBubbleLabel(-2)).toBe(`${MOMENT_MINUS_SIGN}2`);
    expect(momentBubbleLabel(-1)).not.toContain('-');
    // The bubble never re-derives the arithmetic: it is the shared
    // formatSignedMomentValue output for the magnitude and sign. Defensive:
    // a malformed value stays well-formed rather than painting NaN.
    for (const value of [1, 2, -1, -2]) {
      expect(momentBubbleLabel(value)).toBe(
        formatSignedMomentValue(Math.abs(value), value < 0),
      );
    }
    expect(momentBubbleLabel(Number.NaN)).toBe('+0');
  });

  it('keeps every bubble numeral inside the bubble rim at the shared size (AC1)', () => {
    // A signed +1/+2/−1/−2 is two glyphs — the widest label a bubble paints;
    // the nominal 0.62 em advance keeps it inside the bubble rim.
    expect(MOMENT_BUBBLE_FONT_SIZE).toBeLessThan(BADGE_NUMERAL_FONT_SIZE);
    for (const value of [1, 2, -1, -2]) {
      const label = momentBubbleLabel(value);
      expect(label).toHaveLength(2);
      const width = label.length * MOMENT_BUBBLE_FONT_SIZE * 0.62;
      expect(width, `${label} overflows the bubble`).toBeLessThanOrEqual(
        MOMENT_BUBBLE_RADIUS * 2 - 2,
      );
    }
  });

  it('sits directly below the main strength badge in the top-left stamp column (AC1)', () => {
    const centre = momentBubbleCentre(0);
    const region = momentBubbleRegion(0);
    // Centred on the badge's x, with its top edge below the badge's bottom.
    expect(centre.x).toBeCloseTo(BADGE_CENTRE.x, 9);
    expect(region.y).toBeGreaterThanOrEqual(BADGE_CENTRE.y + BADGE_RADIUS);
    // Whole circle inside the card bounds.
    expect(regionWithinCard(region)).toBe(true);
  });

  for (const index of [0, 1]) {
    it(`keeps moment bubble index ${index} clear of every face region and inside the card (AC5)`, () => {
      const region = momentBubbleRegion(index);
      expect(regionWithinCard(region), `bubble ${index} escapes the card`).toBe(true);
      for (const { name, region: obstacle } of OBSTACLES) {
        expect(
          regionsOverlap(region, obstacle),
          `bubble ${index} overlaps the ${name}`,
        ).toBe(false);
      }
    });
  }

  it('lays a second bubble out below the first without overlap (AC5)', () => {
    // The helper takes a bubble index so a future multi-moment figure needs no
    // redesign; today the one-moment-per-figure cap means only index 0 paints.
    const first = momentBubbleRegion(0);
    const second = momentBubbleRegion(1);
    expect(second.y).toBeGreaterThan(first.y);
    expect(second.x).toBeCloseTo(first.x, 9);
    expect(regionsOverlap(first, second)).toBe(false);
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  });

});
