/**
 * 1916: The Rising — renderer-free card-tooltip text composition.
 *
 * The card face no longer paints the character description; the description —
 * and every other fact about a card — lives in the tooltip the engine's
 * shared {@link TooltipManager} overlays on hover / press-and-hold. This
 * module composes and width-wraps that text so the renderer only has to feed
 * it to the manager, keeping every line inside the tooltip's own width
 * budget. It is deliberately free of Phaser and scene imports so the
 * composition is unit-testable headlessly (matches the
 * {@link TheRisingCardFace} precedent), and it stays the single place where
 * the "all the information about the card" contract lives. The same
 * composition also feeds the **right-click context menu**
 * ({@link ./TheRisingContextMenu}), so the menu's detail block shows exactly
 * the tooltip's facts — including the stack summary — and the two surfaces
 * can never disagree (RISE-0MWO84H4V000ESXO).
 *
 * **Why the width budget, not a character count.** The DOM overlay the engine
 * paints is capped at 320 px wide with 8 px padding a side. A fixed
 * character count says nothing about how wide the glyphs are, so a
 * description that fits at 12 px Arial would overflow in any wider font.
 * Wrapping is therefore derived from {@link CARD_TOOLTIP_MAX_WIDTH_PX} ÷ an
 * average glyph advance ({@link CARD_TOOLTIP_CHAR_WIDTH_PX}), and long
 * unbreakable tokens (URLs) break at `/`, `?`, `_`, `&`, `-` and `.`
 * boundaries instead of spilling past the box.
 *
 * Composition (one logical line per fact):
 *
 *   figure name
 *   Dates: <range>
 *   Era: <era chapter title>
 *   Strength: <1|2|3>
 *   <description>
 *   <stack summary block, when the card sits in a stack>
 *   <slot-moment block, when the card's slot bears a moment>
 *   <extra lines, e.g. portrait attribution>
 *
 * @module TheRisingCardTooltip
 */

import { momentParticipants, type Adversary, type MomentCard, type MomentSide, type Spirit } from './TheRisingContent';
import { effectiveStrength } from './TheRisingState';
import { formatSignedMomentValue, momentValuePhrase } from './scenes/TheRisingCardFace';

/** The DOM tooltip's usable content width: 320 px cap minus 8 px padding each side. */
export const CARD_TOOLTIP_MAX_WIDTH_PX = 304;

/** Font size (px) the engine's DOM overlay paints tooltip text at. */
export const CARD_TOOLTIP_FONT_SIZE_PX = 12;

/**
 * Average glyph advance, in px, for one 12 px Arial character.
 *
 * A conservative estimate (a typical Arial 12 px average is ≈ 6.0–6.3 px per
 * character incl. spaces) so a wrapped line with slightly wide glyphs still
 * fits the 304 px budget.
 */
export const CARD_TOOLTIP_CHAR_WIDTH_PX = 6.6;

/** Width budget the wrapping helpers derive their line limit from. */
export interface TooltipWidthBudget {
  /** The tooltip content width in px the lines must fit inside. */
  readonly maxWidthPx: number;
  /** Assumed average glyph advance in px for one character. */
  readonly charWidthPx: number;
}

/** The shipped tooltip's width budget (the default for every wrapper). */
export const DEFAULT_TOOLTIP_WIDTH_BUDGET: TooltipWidthBudget = {
  maxWidthPx: CARD_TOOLTIP_MAX_WIDTH_PX,
  charWidthPx: CARD_TOOLTIP_CHAR_WIDTH_PX,
};

/** The maximum whole characters that fit one tooltip line at a budget. */
export function tooltipCharsPerLine(
  budget: TooltipWidthBudget = DEFAULT_TOOLTIP_WIDTH_BUDGET,
): number {
  if (budget.maxWidthPx <= 0 || !Number.isFinite(budget.maxWidthPx)) return 1;
  const perChar = budget.charWidthPx > 0 ? budget.charWidthPx : CARD_TOOLTIP_CHAR_WIDTH_PX;
  return Math.max(1, Math.floor(budget.maxWidthPx / perChar));
}

/** Characters at which a long unbroken token may be broken. */
const URL_BREAK_CHARACTERS = new Set(['/', '?', '_', '&', '-', '.']);

/** The last index (exclusive) at which `token` may be broken within `maxChars`. */
function lastBreakIndex(token: string, maxChars: number): number {
  for (let i = Math.min(maxChars, token.length) - 1; i >= 0; i -= 1) {
    if (URL_BREAK_CHARACTERS.has(token[i])) return i + 1;
  }
  return -1;
}

/**
 * Break a single token (a word or a URL) into segments that each fit
 * `maxChars`, preferring `/`, `?`, `_`, `&`, `-` and `.` boundaries.
 *
 * The break character stays with the leading segment (`https://` stays whole
 * and `…jpg` closes a segment), mirroring how a browser would wrap a URL, so
 * joining the segments reproduces the token exactly.
 */
export function breakTooltipToken(token: string, maxChars: number): readonly string[] {
  if (token.length <= maxChars) return [token];
  const segments: string[] = [];
  let rest = token;
  while (rest.length > maxChars) {
    const cut = lastBreakIndex(rest, maxChars);
    const splitAt = cut > 0 ? cut : maxChars;
    segments.push(rest.slice(0, splitAt));
    rest = rest.slice(splitAt);
  }
  segments.push(rest);
  return segments;
}

/**
 * The longest break-aligned head of `token` that fits in `room` characters.
 *
 * Returns `''` when the first `room` characters hold no break character — a
 * partial path segment is never stranded at the end of a line.
 */
function breakAlignedHead(token: string, room: number): string {
  if (room <= 0) return '';
  if (token.length <= room) return token;
  const cut = lastBreakIndex(token, room);
  return cut > 0 ? token.slice(0, cut) : '';
}

/**
 * Wrap plain text to the tooltip's width budget, returning the produced lines.
 *
 * Explicit `\n` boundaries are preserved as paragraph breaks; runs of
 * whitespace collapse; a token longer than one line breaks at URL characters
 * (see {@link breakTooltipToken}), filling what is left of the current line
 * first so a label such as `Portrait URL:` is never left on a line of its own.
 * No returned line exceeds the character budget implied by the width.
 */
export function wrapTooltipText(
  text: string,
  budget: TooltipWidthBudget = DEFAULT_TOOLTIP_WIDTH_BUDGET,
): readonly string[] {
  const maxChars = tooltipCharsPerLine(budget);
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/\s+/).filter((word) => word.length > 0);
    let current = '';

    const placeWord = (word: string): void => {
      // Case 1: the word fits on the current line.
      if (current.length > 0 && current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
        return;
      }
      // Case 2: the word fits a line of its own.
      if (word.length <= maxChars) {
        if (current.length > 0) lines.push(current);
        current = word;
        return;
      }
      // Case 3: the word is longer than a whole line — break it at URL
      // characters, but spend what is left of the current line first.
      let rest = word;
      if (current.length > 0) {
        const head = breakAlignedHead(rest, maxChars - current.length - 1);
        if (head.length > 0) {
          current += ` ${head}`;
          rest = rest.slice(head.length);
        }
        lines.push(current);
        current = '';
      }
      while (rest.length > maxChars) {
        const cut = lastBreakIndex(rest, maxChars);
        const splitAt = cut > 0 ? cut : maxChars;
        lines.push(rest.slice(0, splitAt));
        rest = rest.slice(splitAt);
      }
      current = rest;
    };

    for (const word of words) placeWord(word);
    if (current.length > 0) lines.push(current);
  }
  return lines;
}

/** One member of a stack, as the tooltip names it. */
export interface CardStackSummaryMember {
  /** The member's full name as used on its own card face. */
  readonly name: string;
  /**
   * The member's strength as the stack shows it (`1`–`3` for an undamaged
   * member) — the **effective** value for a damaged one
   * (RISE-0MVXY8JUX004RBAK).
   */
  readonly strength: number;
  /**
   * How many strength points attrition has taken from the member.
   *
   * Absent (or `0`) for an undamaged member, so the line it produces is
   * byte-identical to the pre-attrition tooltip; a positive value makes the
   * line state the reduction (`strength 1, reduced from 3`) rather than leaving
   * a player to wonder why a strength-3 card reads as 1.
   */
  readonly strengthReduction?: number;
}

/**
 * The compact stack read-out a stacked board card's tooltip carries.
 *
 * The member list and the summed total come from the rules' resolution and
 * stack accessors (`stackMembers` / `stackStrength`), never from arithmetic in
 * the renderer, so the tooltip, the face badge and the face-off panel can never
 * disagree about a stack.
 */
export interface CardStackSummary {
  /** Every member, bottom → top. */
  readonly members: readonly CardStackSummaryMember[];
  /** The stack's **summed base strength**. */
  readonly totalStrength: number;
  /** The stack's representative year (`max(deathYear)`), or `null` if unknown. */
  readonly representativeDeathYear: number | null;
}

/**
 * Compose the compact stack summary lines for a card tooltip.
 *
 * A one-card (or empty) side is not a stack: it gets no summary block, because
 * its tooltip already states its own strength. A stack gets one headline line
 * naming the depth, the total and the representative year, then one line per
 * member with that member's own strength — so a player hovering any card of a
 * stack can read the whole membership and never mistakes the stack for a
 * single card (RISE-0MVSRUEZ0009O4QG, parent AC5).
 *
 * Pure and renderer-free (the caller wraps it with {@link wrapTooltipText}).
 *
 * @param summary The stack facts, or `undefined` for an unstacked card.
 * @returns The summary lines, or `[]` when the side holds fewer than two cards.
 */
export function stackSummaryLines(summary: CardStackSummary | undefined): readonly string[] {
  if (!summary || summary.members.length < 2) return [];
  const count = summary.members.length;
  const year =
    summary.representativeDeathYear === null ? 'unknown' : String(summary.representativeDeathYear);
  const lines: string[] = [
    `Stack of ${count} — total strength ${summary.totalStrength}, representative year ${year}`,
  ];
  for (const member of summary.members) {
    lines.push(`${member.name} (strength ${describeMemberStrength(member.strength, member.strengthReduction)})`);
  }
  return lines;
}

/**
 * The **authored** strength a reduced card was damaged from, or `null` when the
 * card is undamaged (RISE-0MVXY8JUX004RBAK).
 *
 * `reduction` absent, `0` or negative means attrition took nothing from the
 * card, so a caller renders exactly the value it always did; a positive
 * reduction yields the authored figure to name alongside the effective one.
 *
 * @param strength The card's effective strength.
 * @param reduction The points attrition has taken from it, if any.
 */
function authoredFrom(strength: number, reduction: number | undefined): number | null {
  if (reduction === undefined || reduction <= 0) return null;
  return strength + reduction;
}

/**
 * One card's strength for a tooltip line, stating the reduction it absorbed.
 *
 * `3` for an undamaged strength-3 card (unchanged output), `1 (reduced from 3)`
 * for the same card after attrition took two points.
 *
 * @param strength The card's effective strength.
 * @param reduction The points attrition has taken from it, if any.
 */
export function describeStrength(strength: number, reduction?: number): string {
  const authored = authoredFrom(strength, reduction);
  return authored === null ? String(strength) : `${strength} (reduced from ${authored})`;
}

/**
 * One stack member's strength for a tooltip line, stating the reduction it
 * absorbed.
 *
 * `2` for an undamaged member (unchanged output), `1, reduced from 3` for the
 * same member after attrition took two points.
 *
 * @param strength The member's effective strength.
 * @param reduction The points attrition has taken from it, if any.
 */
export function describeMemberStrength(strength: number, reduction?: number): string {
  const authored = authoredFrom(strength, reduction);
  return authored === null ? String(strength) : `${strength}, reduced from ${authored}`;
}

/** Every fact a card tooltip must show about one card. */
export interface CardTooltipSource {
  /** Full name as used on the card face. */
  readonly name: string;
  /** Documented date range label (e.g. `1509–1558`). */
  readonly dateRangeLabel: string;
  /** The era chapter title the card belongs to. */
  readonly eraTitle: string;
  /**
   * The card's strength as the board holds it — the **effective** value for a
   * damaged card (RISE-0MVXY8JUX004RBAK).
   */
  readonly strength: number;
  /**
   * The attrition damage the card has absorbed, if any.
   *
   * Absent (or `0`) for an undamaged card, so its tooltip text is
   * byte-identical to the pre-attrition one; a positive value makes the strength
   * line state the reduction.
   */
  readonly strengthReduction?: number;
  /** The description that used to be painted on the face. */
  readonly summary: string;
}

/**
 * Resolve the tooltip facts for a spirit card.
 *
 * @param spirit The spirit card.
 * @param eraTitle The resolved era chapter title for `spirit.eraId`.
 * @param strengthReduction The attrition damage the card has absorbed, if any —
 *   the strength it reports is the **effective** one, with the reduction stated
 *   alongside it (RISE-0MVXY8JUX004RBAK). Omit for an undamaged card.
 */
export function spiritTooltipSource(
  spirit: Spirit,
  eraTitle: string,
  strengthReduction?: number,
): CardTooltipSource {
  return {
    name: spirit.name,
    dateRangeLabel: spirit.dateRange.label,
    eraTitle,
    strength: effectiveStrength(spirit.strength, strengthReduction),
    ...(strengthReduction === undefined || strengthReduction <= 0
      ? {}
      : { strengthReduction }),
    summary: spirit.summary,
  };
}

/**
 * Resolve the tooltip facts for an adversary card.
 *
 * @param adversary The adversary card.
 * @param eraTitle The resolved era chapter title for `adversary.eraId`.
 * @param strengthReduction The attrition damage the card has absorbed, if any —
 *   the strength it reports is the **effective** one, with the reduction stated
 *   alongside it (RISE-0MVXY8JUX004RBAK). Omit for an undamaged card.
 */
export function adversaryTooltipSource(
  adversary: Adversary,
  eraTitle: string,
  strengthReduction?: number,
): CardTooltipSource {
  return {
    name: adversary.name,
    dateRangeLabel: adversary.dateRange.label,
    eraTitle,
    strength: effectiveStrength(adversary.strength, strengthReduction),
    ...(strengthReduction === undefined || strengthReduction <= 0
      ? {}
      : { strengthReduction }),
    summary: adversary.summary,
  };
}

/**
 * Compose the logical (pre-wrap) tooltip lines for one card.
 *
 * @param source The card facts (spirit or adversary, already era-resolved).
 * @param extraLines Optional additions appended after the description —
 *   the portrait attribution block, for example. Provided by the card
 *   tooltip's callers so the two stay decoupled.
 * @param stackLines Optional compact stack summary ({
 *   @link stackSummaryLines}) placed directly after the description and before
 *   `extraLines`, so the hovered card's own details read first and the stack's
 *   membership follows them.
 * @param attachedLines Optional description of the moment bound to this card's
 *   slot ({@link attachedMomentLines}), placed after the stack summary and
 *   before `extraLines`, so the card's own details, its stack and its slot's
 *   moment all read in that order.
 */
export function cardTooltipLines(
  source: CardTooltipSource,
  extraLines: readonly string[] = [],
  stackLines: readonly string[] = [],
  attachedLines: readonly string[] = [],
): readonly string[] {
  const lines: string[] = [
    source.name,
    `Dates: ${source.dateRangeLabel}`,
    `Era: ${source.eraTitle}`,
    `Strength: ${describeStrength(source.strength, source.strengthReduction)}`,
    source.summary,
  ];
  // A blank separator keeps an appended block (the stack summary, the attached
  // card, the portrait attribution) from reading as part of the description.
  if (stackLines.length > 0) lines.push('', ...stackLines);
  if (attachedLines.length > 0) lines.push('', ...attachedLines);
  if (extraLines.length > 0) lines.push('', ...extraLines);
  return lines;
}

/**
 * Compose the final wrapped tooltip text for one card, ready for
 * `TooltipManager.show()`.
 *
 * Every fact line is width-wrapped, so the longest real names, dates,
 * descriptions and URLs all stay inside the tooltip's own budget.
 */
export function cardTooltipContent(
  source: CardTooltipSource,
  extraLines: readonly string[] = [],
  stackLines: readonly string[] = [],
  attachedLines: readonly string[] = [],
  budget: TooltipWidthBudget = DEFAULT_TOOLTIP_WIDTH_BUDGET,
): string {
  return cardTooltipLines(source, extraLines, stackLines, attachedLines)
    .map((line) => wrapTooltipText(line, budget).join('\n'))
    .join('\n');
}

// ── Moment-card tooltip ─────────────────────────────────────────────────────
//
// A moment card is not a figure: it has no dates, no era and no authored
// strength. Its tooltip carries the three facts the key-moments design deferred
// to the implementation (`docs/key-moments-design.md`): the **full historical
// text**, the **figures involved**, and the **polarity rule**. It reuses this
// module's width-wrapping so a long moment text stays inside the same
// {@link CARD_TOOLTIP_MAX_WIDTH_PX} budget as every figure tooltip
// (`RISE-0MWJ74HD700475S1` AC5).

/** Every fact a moment card tooltip must show. */
export interface MomentTooltipSource {
  /** The moment card's title (its face name). */
  readonly title: string;
  /** The **full** historical moment text, unmodified. */
  readonly text: string;
  /** The display names of the figures involved, in the moment's declared order. */
  readonly figures: readonly string[];
  /** The moment's strength magnitude. */
  readonly value: number;
  /** Whether the moment is single-person, two-person or concession. */
  readonly polarity: 'single' | 'two-person' | 'concession';
  /**
   * The deck side the card is authored on. The two-person and concession
   * polarity copy reads from this side (`RISE-0MXSTT9P7006MGNO` AC1/AC3),
   * mirroring the rules layer's slot-aura read.
   */
  readonly side: MomentSide;
  /** The key figure's display name (own-side participant whose strength doubles). */
  readonly keyFigure?: string;
  /** The named enemy's display name (opposing participant that loses `value`). */
  readonly namedEnemy?: string;
  /** The named actor's display name (the opposing adversary a concession moment names). */
  readonly namedActor?: string;
}

/**
 * Resolve the tooltip facts for a moment card.
 *
 * @param moment The moment card.
 * @param figureNames The display names of `moment.figures`, already resolved
 *   through the shared figure namespace by the caller.
 */
export function momentTooltipSource(
  moment: MomentCard,
  figureNames: readonly string[],
): MomentTooltipSource {
  const roles = momentParticipants(moment);
  const nameOf = (figureId: string | null): string | undefined => {
    if (figureId === null) return undefined;
    const index = moment.figures.indexOf(figureId);
    return index >= 0 ? (figureNames[index] ?? figureId) : figureId;
  };
  const keyFigure = nameOf(roles.keyFigure);
  const namedEnemy = nameOf(roles.namedEnemy);
  const namedActor = nameOf(roles.namedActor);
  return {
    title: moment.title,
    text: moment.text,
    figures: figureNames,
    value: moment.value,
    polarity: moment.polarity,
    side: moment.side,
    ...(keyFigure === undefined ? {} : { keyFigure }),
    ...(namedEnemy === undefined ? {} : { namedEnemy }),
    ...(namedActor === undefined ? {} : { namedActor }),
  };
}

/**
 * The polarity rule sentence a moment tooltip ends with.
 *
 * This is the GDD's deferred "polarity rule" field, written from the same
 * {@link formatSignedMomentValue} helper the face badge and text use, so a
 * player reading the tooltip and looking at the badge can never see two
 * different values (`RISE-0MWJ74HD700475S1` AC2, AC5). It restates the
 * slot-aura rule: every allied character gains the authored value, the card's
 * own-side key figure doubles its printed strength in place of that bonus,
 * and a two-person card's opposing named enemy is reduced by the authored
 * value (a single-person moment names no enemy).
 *
 * A two-person rule reads from the card's own side (`RISE-0MXSTT9P7006MGNO`
 * AC1): the card's own participant is the doubled key figure and the opposing
 * participant the reduced named enemy, so an adversary card mirrors the
 * spirit wording. A **concession** rule states the slot-wide conversion: every
 * allied character on the slot adds `+value` and every adversary there (the
 * named actor and every other adversary) is reduced by `value`.
 *
 * @param polarity Whether the moment is single-person, two-person or concession.
 * @param value The moment's authored strength magnitude.
 * @param side The deck side the card is authored on.
 */
export function momentPolarityRule(
  polarity: 'single' | 'two-person' | 'concession',
  value: number,
  side: MomentSide,
): string {
  const signed = formatSignedMomentValue(value);
  if (polarity === 'single') {
    return `Single-person: place on a timeline slot — every allied character on that slot adds ${signed} strength; its key figure doubles its printed strength in place of the bonus (positive only, no named enemy).`;
  }
  if (polarity === 'concession') {
    return `Concession: place on a timeline slot — every allied character on that slot adds ${signed} strength, and every adversary on the slot (the named actor and every other adversary there) is reduced by ${value} strength.`;
  }
  const opposing: MomentSide = side === 'spirit' ? 'adversary' : 'spirit';
  return `Two-person: place on a timeline slot — every allied character on that slot adds ${signed} strength; the key figure (${side} participant) doubles its printed strength in place of the bonus, and the named enemy (${opposing} participant) is reduced by ${value} strength.`;
}

/**
 * Compose the logical (pre-wrap) moment tooltip lines.
 *
 * Composition (one logical line per fact):
 *
 *   <title>
 *   Figures: <name, name>
 *   Value: +N strength | +N spirit / −N adversary
 *   <full historical text>
 *   <polarity rule>
 *
 * @param source The moment facts (figure names already resolved).
 */
export function momentTooltipLines(source: MomentTooltipSource): readonly string[] {
  const roleParts: string[] = [];
  if (source.keyFigure !== undefined) roleParts.push(`${source.keyFigure} (key figure)`);
  if (source.namedEnemy !== undefined) roleParts.push(`${source.namedEnemy} (named enemy)`);
  if (source.namedActor !== undefined) roleParts.push(`${source.namedActor} (named actor)`);
  const figures =
    roleParts.length > 0
      ? roleParts.join(', ')
      : source.figures.length > 0
        ? source.figures.join(', ')
        : 'unknown';
  return [
    source.title,
    `Figures: ${figures}`,
    `Value: ${momentValuePhrase(source)}`,
    source.text,
    '',
    momentPolarityRule(source.polarity, source.value, source.side),
  ];
}

/**
 * Compose the final wrapped moment tooltip text, ready for
 * `TooltipManager.show()`.
 *
 * Every fact line is width-wrapped, so the longest moment texts stay inside the
 * tooltip's own budget.
 */
export function momentTooltipContent(
  source: MomentTooltipSource,
  budget: TooltipWidthBudget = DEFAULT_TOOLTIP_WIDTH_BUDGET,
): string {
  return momentTooltipLines(source)
    .map((line) => wrapTooltipText(line, budget).join('\n'))
    .join('\n');
}

// ── Slot-bound moment on the figures of its slot ────────────────────────────
//
// A moment is bound to a slot's owning side (`surfacing.momentId` on every
// allied figure of that slot). The figure's tooltip already lists the figure's
// own facts and, when it sits in a stack, the stack membership — but it said
// nothing about the moment bound to its slot, so a player had to guess what the
// moment does (RISE-0MWTXTO86004BKXJ). These helpers append the moment's
// **full** details — its title, figures, value, historical text and polarity
// rule — to the figure's tooltip, reusing the same width budget as every other
// tooltip block.

/**
 * Compose the logical (pre-wrap) lines describing the moment bound to a figure's
 * slot (RISE-0MWTXTO86004BKXJ).
 *
 * The block is the moment's own tooltip composition with a labelled header
 * (`Moment on this slot: <title>`) in place of the bare title: when appended
 * below a figure's own details, a bare title could be mistaken for the figure's,
 * so the label makes clear that this is the moment bound to its slot. The rest
 * of the block — figures, value, full historical text and polarity rule — is
 * exactly {@link momentTooltipLines}'s output, so the slot moment's description
 * can never drift from its own tooltip.
 *
 * @param source The slot moment's facts (figure names already resolved), or
 *   `undefined` when the slot has no moment. An absent moment yields `[]`, which
 *   keeps a moment-less card's tooltip byte-identical.
 * @returns The slot-moment lines, or `[]` when there is no moment.
 */
export function attachedMomentLines(
  source: MomentTooltipSource | undefined,
): readonly string[] {
  if (!source) return [];
  // Drop the moment's bare title; the labelled header replaces it.
  const [, ...facts] = momentTooltipLines(source);
  return [`Moment on this slot: ${source.title}`, ...facts];
}
