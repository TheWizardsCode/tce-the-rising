/**
 * 1916: The Rising — pure card-face layout metrics.
 *
 * This module is the single source of truth for the geometry of a spirit or
 * adversary card face. It is deliberately free of Phaser and of any scene
 * import so the layout can be asserted by fast unit tests: the renderer
 * consumes these constants, and the tests assert the properties that matter
 * (the enlarged 132×163 face, the art region's 140:190 portrait aspect ratio,
 * its containment inside the card, its non-overlap with the text bands, and
 * the strength badge's geometry and legible colour mapping).
 *
 * Regions use a **card-local, top-left origin** coordinate system
 * (`0…CARD_FACE_WIDTH` × `0…CARD_FACE_HEIGHT`). The renderer converts them to
 * the centre-relative coordinates Phaser containers expect via
 * {@link regionCentre}.
 *
 * Card-face composition, top to bottom (description moved to the card
 * tooltip, RISE-0MVN2CN56000P3BO):
 *
 *   accent band → portrait art region → name → dates
 *
 * with the strength badge overlaid in the top-left corner and the accent band
 * starting to its right, so the band's era positions are never covered. The
 * description (`summary`) no longer paints on the face — it lives in the card
 * tooltip — and the freed band is spent on a larger, single-line dates band.
 *
 * **Top-left badge (RISE-0MVWVW3J8003QBCX).** The badge sits in the top-left
 * corner, the one edge an overlapping stack neighbour does not cover, so a
 * covered member's strength stays readable in a fan.
 *
 * **Every card paints its own strength (RISE-0MW122SOF006HFB7).** Each card
 * face in a board stack — the top card included — badges **its own** effective
 * strength ({@link cardBadgeStrength}); no face paints a summed stack total and
 * no `×N` count pill is drawn on a card face (`RISE-0MW122SOF006HFB7`
 * supersedes the summed-badge and count-pill card-face presentation of
 * `RISE-0MVSRUEZ0009O4QG`). The stack's summed total stays a rules value,
 * surfaced by the card tooltip's stack summary and by the face-off panel's
 * per-side counts and totals (`formatStackCountLabel`). The space the pill
 * vacated below the badge is deliberately left empty, so the badge, art and
 * text-band geometry are unchanged.
 *
 * **Enlarged card size (RISE-0MVHAIMRX009TANS).** The face is rendered at
 * **132×163** logical pixels — the wider portrait format chosen by the
 * producer on 2026-10-24 (option B). The original 96:130 face caps out at
 * 114×154: its three stacked rows (adversary hand, the 2 × height shared-board
 * stack and player hand) fill the 655 px between the 9% HUD band and the
 * bottom of the 1280×720 viewport, which left the screen's side margins — over
 * half of every card row's width — unused. The wider card spends that space:
 * ≈0.810 aspect (still portrait), rows still fit with a 7% HUD band and ~5 px
 * inter-row gaps, and the name/dates bands are 38% wider.
 *
 * The original design was 96×130; every metric below is declared at that base
 * size and scaled, so a future resize stays a small change:
 *
 *   - horizontal metrics scale by `132 / 96` (1.375);
 *   - vertical metrics scale by `163 / 130` (≈1.2538);
 *   - the portrait art region scales uniformly by the **vertical** ratio (the
 *     face's binding dimension) so it keeps the canonical 140:190 portrait
 *     ratio *exactly* (52.66 × 71.47) and stays centred in the wider face. The
 *     horizontal ratio cannot apply to it: it would outgrow the vertical band
 *     between the accent band and the name band;
 *   - the three face font sizes round to whole pixels: name **12**,
 *     dates **19**, badge numeral **15**. (The 11 px summary font is gone
 *     with the description band that moved to the tooltip.)
 *
 * @module src/scenes/TheRisingCardFace
 */

import { effectiveStrength } from '../TheRisingState';
import type { MomentSide } from '../TheRisingContent';

/** Width of a rendered card face, in logical pixels (132 = 96 × 1.375). */
export const CARD_FACE_WIDTH = 132;

/** Height of a rendered card face, in logical pixels (163 ≈ 130 × 1.2538). */
export const CARD_FACE_HEIGHT = 163;

/**
 * The original card-face design size every inner metric is derived from.
 *
 * Declaring the composition at this base and scaling it keeps every proportion
 * intact when {@link CARD_FACE_WIDTH}/{@link CARD_FACE_HEIGHT} change.
 */
const BASE_CARD_FACE_WIDTH = 96;
const BASE_CARD_FACE_HEIGHT = 130;

/** Horizontal scale applied to every inner card-face metric (1.375). */
export const CARD_FACE_SCALE_X = CARD_FACE_WIDTH / BASE_CARD_FACE_WIDTH;

/** Vertical scale applied to every inner card-face metric (≈1.2538). */
export const CARD_FACE_SCALE_Y = CARD_FACE_HEIGHT / BASE_CARD_FACE_HEIGHT;

/** A rectangle in card-local, top-left-origin coordinates. */
export interface CardFaceRegion {
  /** Left edge, in card-local pixels. */
  readonly x: number;
  /** Top edge, in card-local pixels. */
  readonly y: number;
  /** Width, in card-local pixels. */
  readonly width: number;
  /** Height, in card-local pixels. */
  readonly height: number;
}

/**
 * The canonical portrait aspect ratio (140 wide × 190 tall).
 *
 * Every art region must preserve this ratio so a fit-inside portrait is never
 * distorted (`public/assets/CREDITS.md`: "Canonical card art").
 */
export const PORTRAIT_ASPECT_RATIO = 140 / 190;

/** Scale a base-size region proportionally to the rendered card. */
function scaleRegion(
  base: CardFaceRegion,
  scaleX: number = CARD_FACE_SCALE_X,
  scaleY: number = CARD_FACE_SCALE_Y,
): CardFaceRegion {
  return {
    x: base.x * scaleX,
    y: base.y * scaleY,
    width: base.width * scaleX,
    height: base.height * scaleY,
  };
}

/**
 * The era timeline strip across the top of the face (at 96×130: `{23, 4, 68, 10}`).
 *
 * It starts **clear of the top-left strength badge** (base `{12, 10}` centre,
 * radius 9), because the badge is a corner stamp drawn over the face and would
 * otherwise cover the strip's leftmost era position completely — including the
 * oldest era's block (RISE-0MVPX79RN004Y01L). It keeps the same 4 px top inset
 * and 5 px right inset the full-width band had, so the face's outer margins are
 * unchanged.
 */
export const CARD_ACCENT_REGION: CardFaceRegion = scaleRegion({
  x: 23,
  y: 4,
  width: 68,
  height: 10,
});

/**
 * The dedicated portrait region — the dominant element of the face.
 *
 * At the 96×130 base it is 42 × 57 (exactly 140:190, i.e. 14:19 at 3×). Under
 * the wider 132×163 format it scales uniformly by the **vertical** ratio: the
 * horizontal ratio would push it past the name band (the wider face has 37.5%
 * more width but only 25.4% more height), so the portrait follows the face's
 * binding dimension instead — keeping the 140:190 ratio exact while staying
 * fully inside the card, clear of the accent band above and the text bands
 * below, and centred horizontally.
 */
const BASE_ART_WIDTH = 42;
const BASE_ART_HEIGHT = 57;
const SCALED_ART_WIDTH = BASE_ART_WIDTH * CARD_FACE_SCALE_Y;
const SCALED_ART_HEIGHT = BASE_ART_HEIGHT * CARD_FACE_SCALE_Y;

export const CARD_ART_REGION: CardFaceRegion = {
  x: (CARD_FACE_WIDTH - SCALED_ART_WIDTH) / 2,
  y: 16 * CARD_FACE_SCALE_Y,
  width: SCALED_ART_WIDTH,
  height: SCALED_ART_HEIGHT,
};

/** The figure-name band, immediately below the art region (base: `{4, 74, 88, 21}`). */
export const CARD_NAME_REGION: CardFaceRegion = scaleRegion({
  x: 4,
  y: 74,
  width: 88,
  height: 21,
});

/**
 * The dates band, immediately below the name.
 *
 * Occupies the band the description used to (base: `{4, 96, 88, 27}` — the
 * old 8 px dates band plus the 19 px summary band it absorbed when the
 * description moved to the tooltip, RISE-0MVN2CN56000P3BO), so the larger
 * single-line dates have room without shrinking the name band.
 */
export const CARD_DATES_REGION: CardFaceRegion = scaleRegion({
  x: 4,
  y: 96,
  width: 88,
  height: 27,
});

// ── Moment-card face geometry ───────────────────────────────────────────────
//
// A moment card is the second card type (see `docs/key-moments-design.md`). It
// shares the 132×163 face and the figure face's family anatomy — a top-left
// value badge, a portrait art region, a name band and a text band — but it
// carries **no dates band**: a moment is an event, not a lifespan, so the
// moment text occupies exactly the band the figure dates use. A two-person
// moment splits the art region into two side-by-side participant portraits, each
// still on the canonical 140:190 standard.

/**
 * The single-participant moment art region.
 *
 * Identical to the figure {@link CARD_ART_REGION}: a one-person moment shows its
 * one participant's portrait exactly where a figure face shows its figure, so
 * the two card types read as one family.
 */
export const CARD_MOMENT_SINGLE_ART_REGION: CardFaceRegion = CARD_ART_REGION;

/** Height (card-local px) of each portrait in a two-person moment's split. */
const MOMENT_DUAL_ART_HEIGHT = 58;

/** Horizontal gap (card-local px) between the two participant portraits. */
const MOMENT_DUAL_ART_GAP = 6;

/**
 * Width of one portrait in a two-person split.
 *
 * Derived from the height so the region keeps the canonical 140:190 portrait
 * aspect ratio exactly; the split never stretches or crops a participant.
 */
const MOMENT_DUAL_ART_WIDTH = MOMENT_DUAL_ART_HEIGHT * PORTRAIT_ASPECT_RATIO;

/**
 * Top edge of the two-person portraits.
 *
 * Sits just below the top-left value badge (which ends at
 * `BADGE_CENTRE.y + BADGE_RADIUS` ≈ 24.9 px) so the badge never covers either
 * portrait, and high enough that the portraits finish clear of the name band
 * (which starts at ≈92.8 px).
 */
const MOMENT_DUAL_ART_Y = 25.5;

/** Left edge that centres the two portraits (plus their gap) on the card. */
const MOMENT_DUAL_ART_LEFT_X =
  (CARD_FACE_WIDTH - (2 * MOMENT_DUAL_ART_WIDTH + MOMENT_DUAL_ART_GAP)) / 2;

/**
 * The two participant portraits of a two-person moment, spirit side first.
 *
 * Both regions lie inside the card, never overlap each other or the badge, and
 * each preserves the 140:190 portrait aspect ratio. The **spirit** participant
 * is painted left (carrying the `+N` polarity) and the **adversary** participant
 * right (carrying the `−N` polarity), so the fork reads on the face
 * (`RISE-0MWJ74HD700475S1` AC4).
 */
export const CARD_MOMENT_DUAL_ART_REGIONS: readonly [CardFaceRegion, CardFaceRegion] = [
  {
    x: MOMENT_DUAL_ART_LEFT_X,
    y: MOMENT_DUAL_ART_Y,
    width: MOMENT_DUAL_ART_WIDTH,
    height: MOMENT_DUAL_ART_HEIGHT,
  },
  {
    x: MOMENT_DUAL_ART_LEFT_X + MOMENT_DUAL_ART_WIDTH + MOMENT_DUAL_ART_GAP,
    y: MOMENT_DUAL_ART_Y,
    width: MOMENT_DUAL_ART_WIDTH,
    height: MOMENT_DUAL_ART_HEIGHT,
  },
];

/**
 * The participant art region(s) for a moment with `participantCount` figures.
 *
 * One participant resolves to {@link CARD_MOMENT_SINGLE_ART_REGION}; two or more
 * resolve to the side-by-side {@link CARD_MOMENT_DUAL_ART_REGIONS}. Every region
 * preserves the canonical portrait aspect ratio.
 *
 * @param participantCount The number of figures involved in the moment.
 */
export function momentParticipantArtRegions(
  participantCount: number,
): readonly CardFaceRegion[] {
  return participantCount >= 2
    ? CARD_MOMENT_DUAL_ART_REGIONS
    : [CARD_MOMENT_SINGLE_ART_REGION];
}

/**
 * The moment-text band.
 *
 * A moment has no dates, so the band the figure face spends on its (enlarged)
 * dates carries the moment's historical text and its signed value. It uses the
 * figure dates region's exact geometry, keeping the text bands of both card
 * types aligned.
 */
export const CARD_MOMENT_TEXT_REGION: CardFaceRegion = CARD_DATES_REGION;

/**
 * Font size (px) of the moment text on the face (7 px at the base size).
 *
 * Smaller than the figure name (12 px) and the figure dates (19 px) because the
 * moment text is prose, wrapped to three lines; the **full** historical text
 * lives in the tooltip (`RISE-0MWJ74HD700475S1` AC5).
 */
export const CARD_MOMENT_TEXT_FONT_SIZE = Math.round(7 * CARD_FACE_SCALE_X);

/** Maximum rendered lines for the moment text (the full text is in the tooltip). */
export const CARD_MOMENT_TEXT_MAX_LINES = 3;

/** Radius of the circular strength badge, in card-local pixels (base: 9). */
export const BADGE_RADIUS = 9 * CARD_FACE_SCALE_X;

/**
 * Centre of the strength badge in card-local coordinates: the top-left corner
 * (base: `{12, 10}`).
 *
 * The badge is the mirror of the original top-right corner (base `{84, 10}`,
 * mirrored to `96 − 84 = 12`): it clears the portrait art region, so it reads
 * as a corner stamp, and it sits in the corner an overlapping stack neighbour
 * never covers (RISE-0MVWVW3J8003QBCX). The era strip starts to its right
 * ({@link CARD_ACCENT_REGION}), so the badge never hides an era position.
 */
export const BADGE_CENTRE = {
  x: 12 * CARD_FACE_SCALE_X,
  y: 10 * CARD_FACE_SCALE_Y,
} as const;

/**
 * Bounding box of the top-left value badge on a moment face.
 *
 * The moment value badge reuses the figure strength badge's exact centre and
 * radius ({@link BADGE_CENTRE}, {@link BADGE_RADIUS}) so the two card types
 * share one top-left stamp idiom. Exposed as a region so the metrics tests can
 * assert containment and non-overlap without a renderer
 * (`RISE-0MWJ74HD700475S1` AC1).
 */
export const MOMENT_VALUE_BADGE_REGION: CardFaceRegion = {
  x: BADGE_CENTRE.x - BADGE_RADIUS,
  y: BADGE_CENTRE.y - BADGE_RADIUS,
  width: BADGE_RADIUS * 2,
  height: BADGE_RADIUS * 2,
};

/**
 * Vertical offset of each board card from its slot centre, as a fraction of
 * the card height.
 *
 * The player's card sits `+offset` and the adversary's `-offset`, so a slot's
 * two cards span `2 × (0.5 + 0.5) = 2 × card height` about the slot centre.
 * At 0.5 the cards exactly touch: both faces stay fully readable while the
 * stack spends no vertical space on an internal gap, which is what lets the
 * widened 132×163 face fit between the two hands (RISE-0MVHAIMRX009TANS AC2).
 */
export const CARD_BOARD_STACK_OFFSET_RATIO = 0.5;

/** A legal strength value shown on a card face. */
export type StrengthValue = 1 | 2 | 3;

/**
 * Badge background colour per strength value.
 *
 * The three colours are visually distinct from one another (green / amber /
 * crimson) and are shared by spirit and adversary faces — a strength value
 * always reads the same on either side of a slot.
 */
export const BADGE_COLOURS: Readonly<Record<StrengthValue, number>> = {
  1: 0x3f7d4a,
  2: 0xb07b1e,
  3: 0x9e2f2f,
};

/**
 * Badge numeral colour per strength value (CSS hex).
 *
 * Paired with {@link BADGE_COLOURS} to keep the numeral legible: every pair
 * exceeds a 4.5:1 WCAG contrast ratio (asserted in
 * `tests/the-rising/TheRisingCardFace.test.ts`).
 */
export const BADGE_NUMERAL_COLOURS: Readonly<Record<StrengthValue, string>> = {
  1: '#ffffff',
  2: '#1a1200',
  3: '#ffffff',
};

/**
 * Stroke colour of a strength badge whose card has **absorbed attrition
 * damage** (parent RISE-0MVWWBT8Y009FMZ6).
 *
 * The numeral alone already shows the reduced value, but a player who does not
 * know the card's authored strength cannot tell a naturally weak card from a
 * damaged one. The stroke marks the difference at a glance — deliberately a
 * vivid orange, distinct from every {@link BADGE_COLOURS} fill and from the
 * neutral cream stroke of an undamaged badge — and it costs no layout: the
 * stroke is drawn inside the badge's existing radius, so a damaged badge sits
 * in exactly the same place and covers exactly the same pixels as before.
 * Undamaged cards keep their shipped stroke, so the flag-off face is
 * byte-identical.
 */
export const BADGE_DAMAGED_STROKE_COLOUR = 0xff7a3d;

/** Font size (px) of the figure name on the face (9 px at the base size). */
export const CARD_NAME_FONT_SIZE = Math.round(9 * CARD_FACE_SCALE_X);

/** Maximum rendered lines for the figure name (long names wrap, then clamp). */
export const CARD_NAME_MAX_LINES = 2;

/**
 * Font size (px) of the dates on the face (14 px at the base size).
 *
 * Enlarged from 7 px base / 10 px rendered to 14 px base / 19 px rendered —
 * 1.9× the previous rendered size — using the band the description vacated
 * (RISE-0MVN2CN56000P3BO AC1): the dates are what the timeline mechanic
 * hangs on, so they get the headline treatment.
 */
export const CARD_DATES_FONT_SIZE = Math.round(14 * CARD_FACE_SCALE_X);

/** Maximum rendered lines for the dates (a single dated range). */
export const CARD_DATES_MAX_LINES = 1;

/**
 * Font size (px) of the badge numeral (11 px at the base size).
 *
 * One size fits every painted numeral: a card face badges its own single-card
 * strength (`0`–`3`), which is always a single digit inside the badge rim, so
 * the multi-digit shrink the stack total needed is gone
 * (`RISE-0MW122SOF006HFB7`).
 */
export const BADGE_NUMERAL_FONT_SIZE = Math.round(11 * CARD_FACE_SCALE_X);

/**
 * The `×N` label for a stack's depth.
 *
 * The multiplication sign (U+00D7) is the conventional "how many" marker and
 * reads unambiguously at card size. A non-positive depth still renders a
 * well-formed `×0` rather than `×NaN`, so a defensive caller never paints
 * garbage. It is **not** painted on a card face (the card-face count pill was
 * removed, `RISE-0MW122SOF006HFB7`): the face-off panel uses it for each
 * side's member count, which is where a stack's depth now reads.
 *
 * @param depth The number of cards in the stack.
 */
export function formatStackCountLabel(depth: number): string {
  return `×${Math.max(0, Math.round(depth))}`;
}

/**
 * The typographic minus sign (U+2212) used in a moment's signed value.
 *
 * A hyphen-minus is the wrong glyph for arithmetic: at card size `−1` reads as a
 * negative value, while `-1` reads as a dash. The one shared formatter below
 * uses this sign so the badge, the moment text and the tooltip always agree
 * (`RISE-0MWJ74HD700475S1` AC2).
 */
export const MOMENT_MINUS_SIGN = '\u2212';

/**
 * Format a moment value with an explicit sign.
 *
 * This is the **single** signed-value formatter the moment face, its text and
 * its tooltip all consume, so they can never disagree (`RISE-0MWJ74HD700475S1`
 * AC2): a magnitude is rendered as `+N` by default, or `−N` (U+2212) for the
 * adversary participant of a two-person moment. A non-positive value still
 * renders a well-formed `+0`/`−0` rather than `NaN`.
 *
 * @param value The moment's strength magnitude.
 * @param negative Whether the value is written on the adversary participant.
 */export function formatSignedMomentValue(value: number, negative = false): string {
  const magnitude = momentMagnitude(value);
  return `${negative ? MOMENT_MINUS_SIGN : '+'}${magnitude}`;
}

/**
 * The whole-number magnitude of a moment value.
 *
 * Non-finite input (a malformed value) reads as `0` rather than leaking `NaN`
 * into a badge or a tooltip, and a negative value is floored at `0` — the sign
 * is conveyed separately by {@link formatSignedMomentValue}.
 */
function momentMagnitude(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

/** The structural subset of a moment the value formatters need. */
export interface MomentValueFace {
  /** The moment's strength magnitude (the shipped range is 1–2). */
  readonly value: number;
  /** Whether the moment is single-person, two-person or concession. */
  readonly polarity: 'single' | 'two-person' | 'concession';
  /**
   * The deck side the card is authored on. A two-person moment's polarity copy
   * reads from this side (`RISE-0MXSTT9P7006MGNO` AC1/AC3): the card's own
   * side receives `+N`, the opposing side `−N`, mirroring
   * `momentSignedValueForCard` in `TheRisingContent`. A concession moment is
   * spirit-side, so the same reading gives its allied spirits `+N` and the
   * opposing adversaries `−N`.
   */
  readonly side: MomentSide;
}

/**
 * The signed value a moment applies to the participant on `participantSide`,
 * read from the card's own side.
 *
 * The presentation-side twin of `momentSignedValueForCard` (`TheRisingContent`)
 * for the structural {@link MomentValueFace} subset: a single-person moment is
 * positive-only, and a two-person or concession moment gives `+moment.value` to
 * the participant on the card's own side and `−moment.value` to the opposing
 * one — the mirror `momentSignedValueForCard` folds
 * (`RISE-0MXSTT9P7006MGNO` AC3). Every moment polarity label routes through
 * here and through {@link formatSignedMomentValue}, so no copy path re-derives
 * a sign locally; `tests/the-rising/MomentPolarityAgreement.test.ts` pins the
 * agreement with the rules helper on every shipped card.
 */
export function momentSignedValueForParticipant(
  moment: MomentValueFace,
  participantSide: MomentSide,
): number {
  if (moment.polarity === 'single') return moment.value;
  return moment.side === participantSide ? moment.value : -moment.value;
}

/** Render the signed value a moment applies to one participant side. */
function formatParticipantSignedValue(
  moment: MomentValueFace,
  participantSide: MomentSide,
): string {
  const signed = momentSignedValueForParticipant(moment, participantSide);
  return formatSignedMomentValue(Math.abs(signed), signed < 0);
}

/**
 * The label painted in a moment card's top-left value badge.
 *
 * A single-person moment is positive-only, so its badge is `+N` (e.g. `+1`). A
 * two-person moment strengthens one participant and weakens the other, so its
 * badge is `±N` (`±1`) — the compact at-a-glance read — while the per-participant
 * `+N` / `−N` labels attach to the two portrait sides
 * ({@link momentParticipantValueLabel}). A concession moment lifts every allied
 * spirit and weakens every adversary on the slot, so it badges `±N` the same
 * way. Both forms derive from {@link formatSignedMomentValue}'s magnitude, so
 * the badge can never contradict the text.
 *
 * @param moment The moment whose value is badged.
 */
export function momentBadgeLabel(moment: MomentValueFace): string {
  if (moment.polarity === 'single') return formatSignedMomentValue(moment.value, false);
  return `±${momentMagnitude(moment.value)}`;
}

/**
 * The signed value label attached to one participant's portrait side.
 *
 * The label carries the signed value the rules actually apply to that
 * participant, read from the card's own side
 * ({@link momentSignedValueForParticipant}): a spirit two-person card puts
 * `+N` on the **spirit** participant and `−N` on the **adversary** participant
 * (`RISE-0MWJ74HD700475S1` AC4), while an adversary two-person card mirrors
 * the reading (`RISE-0MXSTT9P7006MGNO` AC1). A concession card has no key
 * figure, so its allied spirit reads `+N` and its named adversary actor `−N`. A
 * single-person moment is positive-only on either side.
 *
 * @param moment The moment whose value is labelled.
 * @param participantSide Which participant the label sits beside.
 */
export function momentParticipantValueLabel(
  moment: MomentValueFace,
  participantSide: MomentSide,
): string {
  // The card's own-side participant is the key figure, whose printed strength
  // doubles in place of the `+value` bonus; the opposing participant is the
  // named enemy, which loses the authored value.
  if (moment.polarity === 'two-person' && participantSide === moment.side) {
    return '\u00d72';
  }
  return formatParticipantSignedValue(moment, participantSide);
}

/**
 * The signed value as a phrase, for the face text and the tooltip.
 *
 * A single-person moment reads `+N strength`; a two-person moment spells each
 * participant's signed value from the card's own side
 * ({@link momentSignedValueForParticipant}): a spirit card reads
 * `+N spirit / −N adversary`, an adversary card mirrors it
 * `+N adversary / −N spirit` (`RISE-0MXSTT9P7006MGNO` AC1). A concession moment
 * states its slot-wide rule: every allied spirit gains `+N` and every adversary
 * on the slot loses `−N`. Every number comes from
 * {@link formatSignedMomentValue}, the same helper the badge consumes.
 *
 * @param moment The moment whose value is described.
 */
export function momentValuePhrase(moment: MomentValueFace): string {
  if (moment.polarity === 'single') {
    return `${formatSignedMomentValue(moment.value)} strength`;
  }
  if (moment.polarity === 'concession') {
    return `allies ${formatSignedMomentValue(moment.value)} / adversaries ${formatSignedMomentValue(
      moment.value,
      true,
    )} on the slot`;
  }
  // The aura is side-neutral; the key figure and named enemy roles read from
  // the card's own side, so an adversary card mirrors the spirit wording.
  const opposing: MomentSide = moment.side === 'spirit' ? 'adversary' : 'spirit';
  return `allies ${formatSignedMomentValue(moment.value)} / key figure ${moment.side} doubled / named enemy ${opposing} ${formatSignedMomentValue(
    moment.value,
    true,
  )}`;
}

/**
 * The moment's face text: its signed value followed by the historical moment
 * text.
 *
 * The value is written **into** the moment text (producer Q1: badge *and* text),
 * so a player reads the value even when the prose wraps or clamps on the face.
 * The tooltip carries the **unmodified** historical text alongside a separate
 * value line (`RISE-0MWJ74HD700475S1` AC2, AC5).
 *
 * @param moment The moment whose face text is composed.
 */
export function momentFaceText(moment: MomentValueFace & { readonly text: string }): string {
  return `${momentValuePhrase(moment)} — ${moment.text}`;
}

/** Font size (px) of the per-participant signed value labels on a two-person face. */
export const MOMENT_SIDE_VALUE_FONT_SIZE = BADGE_NUMERAL_FONT_SIZE;

/**
 * The card-local anchor for a two-person moment's per-participant value label.
 *
 * Sits centred at the foot of the participant's portrait region so the signed
 * value reads against its own portrait.
 *
 * @param region The participant's art region.
 */
export function momentSideValueAnchor(region: CardFaceRegion): { x: number; y: number } {
  return { x: region.x + region.width / 2, y: region.y + region.height - 2 };
}

// ── Board-figure moment bonus icon (RISE-0MX2DW63R0026YEP, formerly the
//    moment bubble RISE-0MXN08L9B000GJVM) ─────────────────────────────────
//
// A board figure lifted (or, as a two-person moment's named enemy, reduced) by
// a slot-bound moment paints a second, smaller bubble **directly below** its
// main strength badge, in the free top-left stamp column. The two read
// together for the arithmetic the rules fight at:
//
//   main badge    = authored − strengthReduction  (cardBadgeStrength)
//   bonus icon    = rules-layer aura contribution  (slotMomentContributionForFigure)
//   total the rules fight at = the two read together
//
// The bonus icon is per-face and per-character: it lists the value the moment
// contributes to *that* figure (a plain allied `+value`, a key figure's
// doubled printed strength, or a named enemy's `−value`), never a re-derived
// copy of the moment card's own value.
//
// The bubble never folds the moment into the main badge, so a strength-2
// spirit carrying a `+1` moment badges `2` and `+1`, and a damaged strength-2
// spirit (reduction 1) carrying the same moment badges `1` and `+1` — which
// sums to the rules total `max(0, 2 + 1 − 1) = 2`. The geometry below is
// deliberately renderer-free so the non-overlap contract is a metrics test,
// not an eyeball.

/** Radius of the moment-contribution bubble, in card-local pixels (base: 7). */
export const MOMENT_BUBBLE_RADIUS = 7 * CARD_FACE_SCALE_X;

/**
 * Vertical gap (card-local px) between the main strength badge, each moment
 * bubble and the next bubble in the column.
 */
export const MOMENT_BUBBLE_GAP = 2.5;

/**
 * Font size (px) of the numeral painted in a moment bubble.
 *
 * Large enough to read a two-character signed value (`+1` / `−1`) inside the
 * bubble, and smaller than the main badge numeral so the bubble never reads as
 * authored strength.
 */
export const MOMENT_BUBBLE_FONT_SIZE = Math.round(9 * CARD_FACE_SCALE_X);

/**
 * The card-local centre of the `index`-th moment-contribution bubble.
 *
 * The bubble column is centred on the main strength badge's x
 * ({@link BADGE_CENTRE}) and starts directly below the badge's bottom edge, so
 * the bubble sits in the free top-left stamp column. The helper takes a
 * **bubble index** so a figure reached by more than one moment lays out one
 * bubble below another without redesign; the shipped one-moment-per-slot cap 
 * (RISE-0MX0J5RV4003ZQDF) means only index `0` is reachable today, and the
 * metrics test pins both index `0` and index `1` so a future multi-moment model
 * can feed the same column without a redesigned layout.
 *
 * @param index The zero-based bubble index in the column.
 */
export function momentBubbleCentre(index: number): { x: number; y: number } {
  const step = MOMENT_BUBBLE_RADIUS * 2 + MOMENT_BUBBLE_GAP;
  return {
    x: BADGE_CENTRE.x,
    y: BADGE_CENTRE.y + BADGE_RADIUS + MOMENT_BUBBLE_GAP + MOMENT_BUBBLE_RADIUS + index * step,
  };
}

/**
 * The bounding box of the `index`-th moment-contribution bubble (the per-face
 * bonus icon).
 *
 * Exposed as a region so the metrics test can assert containment and
 * non-overlap against the badge, the era band, the portrait, the name band and
 * the dates band without a renderer.
 *
 * @param index The zero-based bubble index in the column.
 */
export function momentBubbleRegion(index: number): CardFaceRegion {
  const centre = momentBubbleCentre(index);
  return {
    x: centre.x - MOMENT_BUBBLE_RADIUS,
    y: centre.y - MOMENT_BUBBLE_RADIUS,
    width: MOMENT_BUBBLE_RADIUS * 2,
    height: MOMENT_BUBBLE_RADIUS * 2,
  };
}

/**
 * The signed-value label painted in a board figure's moment bonus icon (the
 * moment-contribution bubble beside the main strength badge).
 *
 * Delegates to {@link formatSignedMomentValue} — the one signed formatter the
 * moment card face badge, the moment text and the tooltips all consume — so
 * the icon can never disagree with the moment face or the host's tooltip. The
 * signed value itself is the rules-layer aura contribution for that specific
 * character (`slotMomentContributionForFigure` in `src/TheRisingRules.ts`,
 * RISE-0MX2DW63R0026YEP); this helper only renders it: `+N` for a non-negative
 * value, `−N` (U+2212) for a negative one. The renderer never re-derives the
 * contribution.
 *
 * @param signedValue The moment's signed contribution to this card.
 */
export function momentBubbleLabel(signedValue: number): string {
  return formatSignedMomentValue(Math.abs(signedValue), signedValue < 0);
}

/**
 * The numeral painted in a card face's strength badge.
 *
 * Every card face badges **its own** effective strength, so the displayed value
 * is a single card's strength (`0`–`3`) rather than a stack total
 * (`RISE-0MW122SOF006HFB7`). A non-positive value still renders a well-formed
 * `0` rather than `NaN`.
 *
 * @param strength The strength to display on the badge.
 */
export function formatStrengthLabel(strength: number): string {
  return String(Math.max(0, Math.round(strength)));
}

/**
 * The strength a card face's badge paints for **one** card
 * (RISE-0MVXY8JUX004RBAK).
 *
 * A card that has absorbed attrition damage must never show its authored
 * strength: the badge renders the **effective** value (`authored − reduction`,
 * floored at `0`) through the one shared helper the rules and state layers use,
 * so the face, the tooltip and the face-off panel can never disagree about a
 * damaged card. An undamaged card (absent or non-positive reduction) reads its
 * authored strength unchanged, so the flag-off build is byte-identical.
 *
 * The result feeds {@link formatStrengthLabel} and {@link badgeStrengthValue}
 * exactly as an undamaged single-card value does.
 *
 * @param authoredStrength The card's authored (roster) strength.
 * @param strengthReduction The attrition damage the card has absorbed, if any.
 */
export function cardBadgeStrength(
  authoredStrength: number,
  strengthReduction?: number,
): number {
  return effectiveStrength(authoredStrength, strengthReduction);
}

/**
 * The truthful re-paint for a card's strength badge mid-animation
 * (RISE-0MWBX02H2005S77V, parent AC3).
 *
 * A duel exchange reduces a card's **displayed** strength to a new value; the
 * re-paint must paint only the value the rules really produced (the
 * truthful-display constraint), never an invented chip. This pure helper
 * derives that value from the authored strength and the requested reduced
 * strength:
 *
 * - the implied `strengthReduction` is `authored − requested`, floored at `0`
 *   (a requested value above the authored strength is clamped, so the badge
 *   never advertises more than the card really has);
 * - the `displayed` value is that authored strength through the one shared
 *   {@link cardBadgeStrength} helper, so the re-paint can never disagree with
 *   the face, tooltip or face-off panel;
 * - `damaged` is `true` when a real reduction was applied, so the badge gains
 *   the same distinct stroke a card that absorbed attrition already shows.
 */
export interface StrengthBadgeRepaint {
  /** The value the badge paints — the truthful effective strength. */
  readonly displayed: number;
  /** The attrition damage implied by the requested value (never negative). */
  readonly strengthReduction: number;
  /** Whether the card now shows the distinct damaged stroke. */
  readonly damaged: boolean;
}

/**
 * Compute the truthful badge re-paint for a mid-animation strength change.
 *
 * See {@link StrengthBadgeRepaint}. This is presentation only and pure: it
 * reads no display state and mutates nothing, so the duel animator can call it
 * for every exchange and a unit test can pin the truthfulness contract without
 * a live scene.
 *
 * @param authoredStrength The card's authored (roster) strength.
 * @param requestedStrength The reduced strength the exchange asks to display.
 */
export function strengthBadgeRepaint(
  authoredStrength: number,
  requestedStrength: number,
): StrengthBadgeRepaint {
  const strengthReduction = Math.max(0, authoredStrength - requestedStrength);
  const displayed = cardBadgeStrength(authoredStrength, strengthReduction);
  return { displayed, strengthReduction, damaged: strengthReduction > 0 };
}

/**
 * The numeral a card face's badge paints for one card.
 *
 * The reduced value for a damaged card, the authored value otherwise, rendered
 * through the shared badge formatter so a reduced card shows (for example)
 * `1` rather than the `3` it was authored at (RISE-0MVXY8JUX004RBAK).
 *
 * @param authoredStrength The card's authored (roster) strength.
 * @param strengthReduction The attrition damage the card has absorbed, if any.
 */
export function cardBadgeLabel(
  authoredStrength: number,
  strengthReduction?: number,
): string {
  return formatStrengthLabel(cardBadgeStrength(authoredStrength, strengthReduction));
}

/**
 * The badge colour key for a strength value.
 *
 * The badge palette is defined for the 1–3 single-card scale, and every face
 * now displays one card's own effective strength, so the value is always in
 * scale. Values outside it still **clamp** defensively — a non-positive value
 * reads as the lowest green — so a malformed value never indexes a missing
 * colour.
 *
 * @param strength The strength to colour.
 */
export function badgeStrengthValue(strength: number): StrengthValue {
  const clamped = Math.min(3, Math.max(1, Math.round(strength)));
  return clamped as StrengthValue;
}

/**
 * The card-local centre of a region.
 *
 * The renderer adds a card-sized container centred on the card's own centre,
 * so a card-local point `(x, y)` becomes `(x - CARD_FACE_WIDTH / 2,
 * y - CARD_FACE_HEIGHT / 2)` inside its coordinate space.
 *
 * @param region A card-local region.
 * @returns The region centre in card-local coordinates.
 */
export function regionCentre(region: CardFaceRegion): { x: number; y: number } {
  return { x: region.x + region.width / 2, y: region.y + region.height / 2 };
}

/**
 * Convert a card-local point to centre-relative (container) coordinates.
 *
 * @param point A point in card-local top-left-origin coordinates.
 * @returns The same point relative to the card centre.
 */
export function toCardRelative(point: { x: number; y: number }): { x: number; y: number } {
  return { x: point.x - CARD_FACE_WIDTH / 2, y: point.y - CARD_FACE_HEIGHT / 2 };
}

/** True when a region lies fully within the card bounds. */
export function regionWithinCard(region: CardFaceRegion): boolean {
  return (
    region.x >= 0 &&
    region.y >= 0 &&
    region.x + region.width <= CARD_FACE_WIDTH &&
    region.y + region.height <= CARD_FACE_HEIGHT
  );
}

/** True when two regions overlap by a positive area (touching edges do not count). */
export function regionsOverlap(a: CardFaceRegion, b: CardFaceRegion): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** True when `width / height` preserves the canonical portrait aspect ratio. */
export function preservesPortraitAspect(width: number, height: number, tolerance = 1e-6): boolean {
  return Math.abs(width / height - PORTRAIT_ASPECT_RATIO) <= tolerance;
}

/**
 * The fit-inside scale for a source image placed in an arbitrary region.
 *
 * Never crops or stretches: the returned scale is `min(region.width/sourceWidth,
 * region.height/sourceHeight)`, so a portrait larger than the region shrinks to
 * fit and a smaller one is not enlarged beyond the region. This is the generic
 * form {@link artFitScale} uses for the figure art region and the moment face
 * uses for each side-by-side participant region.
 *
 * @param region The destination region.
 * @param sourceWidth The source image width, in pixels.
 * @param sourceHeight The source image height, in pixels.
 */
export function fitScaleWithinRegion(
  region: CardFaceRegion,
  sourceWidth: number,
  sourceHeight: number,
): number {
  if (sourceWidth <= 0 || sourceHeight <= 0) return 1;
  return Math.min(region.width / sourceWidth, region.height / sourceHeight);
}

/**
 * The fit-inside scale for a source image placed in the art region.
 *
 * Never crops or stretches: the returned scale is `min(region.width/sourceWidth,
 * region.height/sourceHeight)`, so a portrait larger than the region shrinks to
 * fit and a smaller one is not enlarged beyond the region.
 *
 * @param sourceWidth The source image width, in pixels.
 * @param sourceHeight The source image height, in pixels.
 * @returns The uniform scale factor to apply to the image.
 */
export function artFitScale(sourceWidth: number, sourceHeight: number): number {
  return fitScaleWithinRegion(CARD_ART_REGION, sourceWidth, sourceHeight);
}

/**
 * The displayed size of a portrait placed in the art region (fit-inside).
 *
 * @param sourceWidth The source image width, in pixels.
 * @param sourceHeight The source image height, in pixels.
 */
export function artDisplaySize(
  sourceWidth: number,
  sourceHeight: number,
): { width: number; height: number } {
  const scale = artFitScale(sourceWidth, sourceHeight);
  return { width: sourceWidth * scale, height: sourceHeight * scale };
}
