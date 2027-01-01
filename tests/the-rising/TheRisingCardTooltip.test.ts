/**
 * 1916: The Rising — card tooltip text composition and width-driven wrapping
 * (RISE-0MVN2CN56000P3BO).
 *
 * The card face no longer paints the character description; it lives in the
 * shared engine tooltip instead. These are behavioural assertions on the pure
 * {@link TheRisingCardTooltip} module the renderer feeds to
 * `TooltipManager.show()`:
 *
 *   - AC2: a card's tooltip carries every fact about that card (name, dates,
 *     era, strength and description), for spirits and adversaries alike;
 *   - AC4: wrapping is derived from the tooltip's width budget, so no produced
 *     line exceeds what the overlay can paint, and a long unbroken token (a
 *     URL-like string) breaks at `/`, `?`, `_`, `&`, `-` or `.` rather than
 *     overflowing the box.
 *
 * Nothing here asserts the Phaser wiring: the scene-level behaviour (the
 * tooltip actually appearing on hover) is asserted in
 * `the-rising-interaction.browser.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  CARD_TOOLTIP_CHAR_WIDTH_PX,
  CARD_TOOLTIP_FONT_SIZE_PX,
  CARD_TOOLTIP_MAX_WIDTH_PX,
  adversaryTooltipSource,
  attachedMomentLines,
  cardTooltipContent,
  cardTooltipLines,
  describeMemberStrength,
  describeStrength,
  spiritTooltipSource,
  stackSummaryLines,
  momentPolarityRule,
  momentTooltipContent,
  momentTooltipLines,
  momentTooltipSource,
  type CardStackSummary,
  tooltipCharsPerLine,
  wrapTooltipText,
  type CardTooltipSource,
  type TooltipWidthBudget,
} from '../../src/TheRisingCardTooltip';
import {
  ADVERSARIES,
  MOMENT_CARDS,
  ROSTER,
  figureNameById,
  type Adversary,
  type MomentCard,
  type Spirit,
} from '../../src/TheRisingContent';
import { MOMENT_MINUS_SIGN } from '../../src/scenes/TheRisingCardFace';

/** Every spirit in the shipped roster. */
const SPIRITS: readonly Spirit[] = ROSTER.spirits;

/** Every adversary in the shipped deck. */
const ADVERSARIES_ALL: readonly Adversary[] = ADVERSARIES;

/** The era title for an era id, as the renderer resolves it. */
function eraTitleOf(eraId: string): string {
  return ROSTER.eras.find((era) => era.id === eraId)?.title ?? eraId;
}

/** The resolved tooltip facts for a spirit, exactly as the renderer feeds them. */
function spiritSource(spirit: Spirit): CardTooltipSource {
  return spiritTooltipSource(spirit, eraTitleOf(spirit.eraId));
}

/** The resolved tooltip facts for an adversary, exactly as the renderer feeds them. */
function adversarySource(adversary: Adversary): CardTooltipSource {
  return adversaryTooltipSource(adversary, eraTitleOf(adversary.eraId));
}

/** Every line the shipped game can produce must fit the tooltip budget. */
function expectLinesFitBudget(content: string): void {
  const limit = tooltipCharsPerLine();
  for (const line of content.split('\n')) {
    expect(line.length, `line "${line}" exceeds the tooltip width budget`).toBeLessThanOrEqual(
      limit,
    );
  }
}

/** Collapse wrapped tooltip text back to single-spaced prose for comparison. */
function flatten(content: string): string {
  return content.replace(/\s+/g, ' ').trim();
}

/** A wider tooltip's budget, for the width-sensitivity assertions. */
const WIDE_BUDGET: TooltipWidthBudget = {
  maxWidthPx: CARD_TOOLTIP_MAX_WIDTH_PX * 2,
  charWidthPx: CARD_TOOLTIP_CHAR_WIDTH_PX,
};

describe('Tooltip width budget (AC4)', () => {
  it('derives the character budget from the tooltip width, not a fixed count', () => {
    // The DOM overlay is 320 px wide with 8 px of horizontal padding a side.
    expect(CARD_TOOLTIP_MAX_WIDTH_PX).toBe(304);
    expect(CARD_TOOLTIP_FONT_SIZE_PX).toBe(12);
    expect(tooltipCharsPerLine()).toBe(
      Math.floor(CARD_TOOLTIP_MAX_WIDTH_PX / CARD_TOOLTIP_CHAR_WIDTH_PX),
    );
  });

  it('yields a larger character budget for a wider tooltip', () => {
    expect(tooltipCharsPerLine(WIDE_BUDGET)).toBe(tooltipCharsPerLine() * 2);
  });

  it('never returns a non-positive budget', () => {
    expect(tooltipCharsPerLine({ maxWidthPx: 0, charWidthPx: CARD_TOOLTIP_CHAR_WIDTH_PX })).toBe(1);
    expect(
      tooltipCharsPerLine({ maxWidthPx: -10, charWidthPx: CARD_TOOLTIP_CHAR_WIDTH_PX }),
    ).toBe(1);
  });
});

describe('Tooltip text wrapping (AC4)', () => {
  it('keeps a short line intact', () => {
    expect(wrapTooltipText('Henry II')).toEqual(['Henry II']);
  });

  it('wraps prose at word boundaries inside the budget', () => {
    const text =
      'The first Norman landings in Wexford, and the consolidation of the English lordship of Ireland.';
    const lines = wrapTooltipText(text);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe(text);
    expectLinesFitBudget(lines.join('\n'));
  });

  it('preserves explicit line breaks as paragraph boundaries', () => {
    const lines = wrapTooltipText('first line\nsecond line');
    expect(lines).toEqual(['first line', 'second line']);
  });

  it('breaks a long unbroken URL at /, ?, _ and . boundaries instead of overflowing', () => {
    const url =
      'https://commons.wikimedia.org/wiki/File:Arthur_Chichester_portrait_by_Sir_William_Orpen,_1913.jpg?download=1';
    const lines = wrapTooltipText(url);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(url);
    expectLinesFitBudget(lines.join('\n'));
    // The break happens after a URL separator, never mid-token by fiat.
    for (const line of lines.slice(0, -1)) {
      expect(['/', '?', '_', '&', '-', '.']).toContain(line[line.length - 1]);
    }
  });

  it('hard-breaks a token with no break character rather than losing characters', () => {
    const token = 'a'.repeat(tooltipCharsPerLine() * 2 + 3);
    const lines = wrapTooltipText(token);
    expect(lines.join('')).toBe(token);
    expectLinesFitBudget(lines.join('\n'));
  });

  it('collapses runs of whitespace and drops empty paragraphs', () => {
    expect(wrapTooltipText('a   b\n\n   c')).toEqual(['a b', 'c']);
  });

  it('longest real source/author/URL values fit the budget when rendered', () => {
    // The worst-case provenance values the attribution item ships
    // (henry-ii source 58 chars, maud-gonne author 52 chars, arthur-chichester
    // URL 115 chars) must all wrap inside the default budget.
    const worstCases = [
      'Source: National Library of Ireland portrait collection (digitised, public domain)',
      'Author: Maud Gonne, photographer Alice Milligan (d. 1953), estate of the artist',
      'Portrait URL: https://commons.wikimedia.org/wiki/File:Arthur_Chichester_portrait_by_Sir_William_Orpen,_1913.jpg',
    ];
    for (const worst of worstCases) {
      expectLinesFitBudget(wrapTooltipText(worst).join('\n'));
    }
  });
});

describe('Card tooltip content (AC2)', () => {
  it('carries every fact about a spirit card', () => {
    const spirit = SPIRITS[0];
    const content = flatten(cardTooltipContent(spiritSource(spirit)));

    expect(content).toContain(spirit.name);
    expect(content).toContain(flatten(spirit.dateRange.label));
    expect(content).toContain(flatten(eraTitleOf(spirit.eraId)));
    expect(content).toContain(`Strength: ${spirit.strength}`);
    expect(content).toContain(flatten(spirit.summary));
  });

  it('carries every fact about an adversary card', () => {
    const adversary = ADVERSARIES_ALL[0];
    const content = flatten(cardTooltipContent(adversarySource(adversary)));

    expect(content).toContain(adversary.name);
    expect(content).toContain(flatten(adversary.dateRange.label));
    expect(content).toContain(flatten(eraTitleOf(adversary.eraId)));
    expect(content).toContain(`Strength: ${adversary.strength}`);
    expect(content).toContain(flatten(adversary.summary));
  });

  it('labels every fact line so a player can read it without the card', () => {
    const spirit = SPIRITS[0];
    const lines = cardTooltipLines(spiritSource(spirit));
    expect(lines.some((line) => line.startsWith('Dates:'))).toBe(true);
    expect(lines.some((line) => line.startsWith('Era:'))).toBe(true);
    expect(lines.some((line) => line.startsWith('Strength:'))).toBe(true);
  });

  it('appends extra fact lines (used for portrait attribution) after the description', () => {
    const spirit = SPIRITS[0];
    const lines = cardTooltipLines(spiritSource(spirit), [
      'Source: Example archive',
      'Licence: CC0-1.0',
    ]);
    expect(lines.slice(-2)).toEqual(['Source: Example archive', 'Licence: CC0-1.0']);
    expect(lines).toContain(spirit.summary);
  });

  it('fits the width budget for every shipped spirit and adversary', () => {
    for (const spirit of SPIRITS) {
      expectLinesFitBudget(cardTooltipContent(spiritSource(spirit)));
    }
    for (const adversary of ADVERSARIES_ALL) {
      expectLinesFitBudget(cardTooltipContent(adversarySource(adversary)));
    }
  });

  it('fits the width budget when the longest attribution values are appended', () => {
    const spirit = SPIRITS[0];
    const content = cardTooltipContent(spiritSource(spirit), [
      'Source: National Gallery of Ireland, Dublin (public-domain reproduction)',
      'Author: Sir William Orpen, RA (1878–1931), photographer unknown',
      'Licence: Public domain',
      'Portrait URL: https://commons.wikimedia.org/wiki/File:Arthur_Chichester_portrait_by_Sir_William_Orpen,_1913.jpg',
    ]);
    expectLinesFitBudget(content);
  });
});

// ── Stack summary (RISE-0MVSRUEZ0009O4QG) ──────────────────
//
// A board card that sits in a stack carries a compact summary of the stack —
// its members' names and individual strengths, the summed total and the
// representative year — after the card's own details, so a player hovering any
// member can read the whole membership and never mistakes a stack for a card.

describe('card tooltip — stack summary', () => {
  /** The stack a `[2, 3]` player stack of real roster cards presents. */
  const STACK: CardStackSummary = {
    members: [
      { name: 'Diarmait Mac Murchada', strength: 2 },
      { name: 'Ruaidrí Ua Conchobair', strength: 3 },
    ],
    totalStrength: 5,
    representativeDeathYear: 1198,
  };

  it('states the depth, the summed total and the representative year first', () => {
    const lines = stackSummaryLines(STACK);
    expect(lines[0]).toBe(
      'Stack of 2 — total strength 5, representative year 1198',
    );
    // Then one line per member, bottom → top, naming its own strength.
    expect(lines.slice(1)).toEqual([
      'Diarmait Mac Murchada (strength 2)',
      'Ruaidrí Ua Conchobair (strength 3)',
    ]);
  });

  it('produces no summary for a single card or an absent stack', () => {
    // A one-card side is not a stack: its own `Strength:` line already says so.
    expect(stackSummaryLines(undefined)).toEqual([]);
    expect(
      stackSummaryLines({
        members: [{ name: 'Diarmait Mac Murchada', strength: 2 }],
        totalStrength: 2,
        representativeDeathYear: 1171,
      }),
    ).toEqual([]);
  });

  it('reports an unknown representative year rather than inventing one', () => {
    const lines = stackSummaryLines({ ...STACK, representativeDeathYear: null });
    expect(lines[0]).toContain('representative year unknown');
  });

  it('places the stack block after the card details and before the attribution', () => {
    const spirit = SPIRITS[0]!;
    const source = spiritSource(spirit);
    const attribution = ['Portrait: Test Artist (CC BY 4.0)'];
    const lines = cardTooltipLines(source, attribution, stackSummaryLines(STACK));

    const detailEnd = lines.indexOf(source.summary);
    const stackStart = lines.indexOf(stackSummaryLines(STACK)[0]!);
    const attributionStart = lines.indexOf(attribution[0]!);
    expect(detailEnd).toBeGreaterThanOrEqual(0);
    // A blank line separates the three blocks.
    expect(lines[stackStart - 1]).toBe('');
    expect(lines[attributionStart - 1]).toBe('');
    expect(stackStart).toBeGreaterThan(detailEnd);
    expect(attributionStart).toBeGreaterThan(stackStart);
  });

  it('wraps every stack line inside the tooltip width budget', () => {
    // The longest real names must wrap rather than overflow the overlay.
    const longest = [...SPIRITS].sort((a, b) => b.name.length - a.name.length)[0]!;
    const summary: CardStackSummary = {
      members: [
        { name: longest.name, strength: 3 },
        { name: longest.name, strength: 3 },
        { name: longest.name, strength: 3 },
      ],
      totalStrength: 9,
      representativeDeathYear: 1603,
    };
    const content = cardTooltipContent(spiritSource(longest), [], stackSummaryLines(summary));
    expectLinesFitBudget(content);
    // The summary is present in the painted text.
    expect(content).toContain('Stack of 3');
    expect(content).toContain('total strength 9');
  });
});

// ── Damaged strength (RISE-0MVXY8JUX004RBAK) ────────────────
//
// A card damaged by attrition must never read as its authored strength in the
// tooltip either: every per-member line states the strength the member actually
// fights at, the stack headline sums those effective values, and the reduction
// is named so a player is never left wondering why a strength-3 card reads 1.
// An undamaged card's tooltip stays byte-identical (regression).

describe('card tooltip — damaged strength (RISE-0MVXY8JUX004RBAK)', () => {
  /** A shipped strength-3 spirit, the card the damaged cases are built from. */
  const STRONG: Spirit = SPIRITS.find((spirit) => spirit.strength === 3)!;

  it('renders a whole strength line unchanged and states the reduction when damaged', () => {
    expect(describeStrength(3)).toBe('3');
    expect(describeStrength(3, 0)).toBe('3');
    expect(describeStrength(1, 2)).toBe('1 (reduced from 3)');
    expect(describeMemberStrength(2)).toBe('2');
    expect(describeMemberStrength(2, 0)).toBe('2');
    expect(describeMemberStrength(1, 2)).toBe('1, reduced from 3');
  });

  it('reports a damaged card’s effective strength and names what it was', () => {
    const source = spiritTooltipSource(STRONG, eraTitleOf(STRONG.eraId), 2);
    // The fact itself is the strength the board holds, not the authored value.
    expect(source.strength).toBe(1);
    expect(source.strengthReduction).toBe(2);
    const lines = cardTooltipLines(source);
    expect(lines).toContain('Strength: 1 (reduced from 3)');
    expect(lines).not.toContain('Strength: 3');
  });

  it('leaves an undamaged card’s tooltip lines byte-identical (flag-off regression)', () => {
    const undamaged = spiritTooltipSource(STRONG, eraTitleOf(STRONG.eraId));
    expect(undamaged.strength).toBe(STRONG.strength);
    expect(undamaged).not.toHaveProperty('strengthReduction');
    expect(cardTooltipLines(undamaged)).toEqual([
      STRONG.name,
      `Dates: ${STRONG.dateRange.label}`,
      `Era: ${eraTitleOf(STRONG.eraId)}`,
      `Strength: ${STRONG.strength}`,
      STRONG.summary,
    ]);
  });

  it('lists each damaged member at its effective strength and states the reduction', () => {
    const damagedStack: CardStackSummary = {
      members: [
        { name: 'Diarmait Mac Murchada', strength: 1, strengthReduction: 1 },
        { name: 'Ruaidrí Ua Conchobair', strength: 2, strengthReduction: 1 },
      ],
      totalStrength: 3,
      representativeDeathYear: 1198,
    };

    const lines = stackSummaryLines(damagedStack);
    // The headline total is the reduced sum the stack accessors reported.
    expect(lines[0]).toBe('Stack of 2 — total strength 3, representative year 1198');
    expect(lines.slice(1)).toEqual([
      'Diarmait Mac Murchada (strength 1, reduced from 2)',
      'Ruaidrí Ua Conchobair (strength 2, reduced from 3)',
    ]);
  });

  it('keeps an undamaged stack’s summary unchanged when no reduction is carried', () => {
    const undamaged: CardStackSummary = {
      members: [
        { name: 'Diarmait Mac Murchada', strength: 2 },
        { name: 'Ruaidrí Ua Conchobair', strength: 3 },
      ],
      totalStrength: 5,
      representativeDeathYear: 1198,
    };
    expect(stackSummaryLines(undamaged)).toEqual([
      'Stack of 2 — total strength 5, representative year 1198',
      'Diarmait Mac Murchada (strength 2)',
      'Ruaidrí Ua Conchobair (strength 3)',
    ]);
  });
});

/**
 * Moment-card tooltip composition (RISE-0MWJ74HD700475S1 AC5).
 *
 * The key-moments design deferred the tooltip fields to the implementation:
 * the **full historical text**, the **figures involved** and the **polarity
 * rule**. These tests pin all three against the shipped moment deck, and assert
 * the composed text stays inside the shared tooltip width budget.
 */
describe('moment card tooltip composition (RISE-0MWJ74HD700475S1)', () => {
  function momentSource(moment: MomentCard) {
    return momentTooltipSource(
      moment,
      moment.figures.map((figureId) => figureNameById(figureId)),
    );
  }

  it('carries the full historical text, the figures involved and the polarity rule', () => {
    for (const moment of MOMENT_CARDS) {
      const lines = momentTooltipLines(momentSource(moment));
      const content = momentTooltipContent(momentSource(moment));

      // The full historical text is present unmodified.
      expect(flatten(content)).toContain(flatten(moment.text));
      // Every participating figure is named (wrapping may split a name
      // across lines, so compare flattened text).
      for (const figureId of moment.figures) {
        expect(flatten(content)).toContain(flatten(figureNameById(figureId)));
      }
      // The polarity rule is present.
      expect(content).toContain(
        moment.polarity === 'single'
          ? 'Single-person'
          : moment.polarity === 'concession'
            ? 'Concession'
            : 'Two-person',
      );
      // The value line uses the shared authored-value read, restated from the
      // card's own side: the key figure doubles and the named enemy is reduced.
      expect(lines).toContain(
        moment.polarity === 'single'
          ? `Value: +${moment.value} strength`
          : moment.polarity === 'concession'
            ? `Value: allies +${moment.value} / adversaries ${MOMENT_MINUS_SIGN}${moment.value} on the slot`
            : moment.side === 'spirit'
              ? `Value: allies +${moment.value} / key figure spirit doubled / named enemy adversary ${MOMENT_MINUS_SIGN}${moment.value}`
              : `Value: allies +${moment.value} / key figure adversary doubled / named enemy spirit ${MOMENT_MINUS_SIGN}${moment.value}`,
      );
    }
  });

  it('states the single-person rule as positive-only with a doubled key figure', () => {
    // Positive-only on either deck side; the key figure doubles and no enemy is named.
    expect(momentPolarityRule('single', 1, 'spirit')).toBe(
      'Single-person: place on a timeline slot — every allied character on that slot adds +1 strength; its key figure doubles its printed strength in place of the bonus (positive only, no named enemy).',
    );
    expect(momentPolarityRule('single', 1, 'adversary')).toBe(
      'Single-person: place on a timeline slot — every allied character on that slot adds +1 strength; its key figure doubles its printed strength in place of the bonus (positive only, no named enemy).',
    );
  });

  it('states the two-person rule as key figure doubled and named enemy reduced for a spirit card', () => {
    expect(momentPolarityRule('two-person', 2, 'spirit')).toBe(
      `Two-person: place on a timeline slot — every allied character on that slot adds +2 strength; the key figure (spirit participant) doubles its printed strength in place of the bonus, and the named enemy (adversary participant) is reduced by 2 strength.`,
    );
  });

  it('mirrors the two-person rule for an adversary card (RISE-0MXSTT9P7006MGNO AC1)', () => {
    expect(momentPolarityRule('two-person', 2, 'adversary')).toBe(
      `Two-person: place on a timeline slot — every allied character on that slot adds +2 strength; the key figure (adversary participant) doubles its printed strength in place of the bonus, and the named enemy (spirit participant) is reduced by 2 strength.`,
    );
  });

  it('states the concession rule as a slot-wide debuff of every adversary (RISE-0MY9CVSG3001I9Y5)', () => {
    expect(momentPolarityRule('concession', 1, 'spirit')).toBe(
      'Concession: place on a timeline slot — every allied character on that slot adds +1 strength, and every adversary on the slot (the named actor and every other adversary there) is reduced by 1 strength.',
    );
    expect(momentPolarityRule('concession', 2, 'spirit')).toContain(
      'every adversary on the slot (the named actor and every other adversary there) is reduced by 2 strength',
    );
  });

  it('wraps every shipped moment tooltip inside the width budget', () => {
    for (const moment of MOMENT_CARDS) {
      expectLinesFitBudget(momentTooltipContent(momentSource(moment)));
    }
  });

  it('ends with a blank separator before the polarity rule', () => {
    const moment = MOMENT_CARDS[0];
    const lines = momentTooltipLines(momentSource(moment));
    const blankIndex = lines.indexOf('');
    expect(blankIndex).toBeGreaterThan(0);
    expect(lines[blankIndex + 1]).toBe(
      momentPolarityRule(moment.polarity, moment.value, moment.side),
    );
  });
});

// ── Attached moment on a host card (RISE-0MWTXTO86004BKXJ) ──
//
// A moment is played **onto** a board figure and attaches to it. The host
// figure's tooltip must explain what the attached card does — its title,
// figures, value, historical text and polarity rule — in addition to the stack
// membership that already ships, so a player can reason about a stack without
// guessing. An unattached card's tooltip stays byte-identical.

describe('card tooltip — attached moment (RISE-0MWTXTO86004BKXJ)', () => {
  function momentSource(moment: MomentCard) {
    return momentTooltipSource(
      moment,
      moment.figures.map((figureId) => figureNameById(figureId)),
    );
  }

  /** The shipped single-person spirit moment the renderer tests use. */
  const SINGLE_MOMENT_ID = 'moment-strongbow-waterford';

  it('contributes no lines when the host card has no attached moment', () => {
    expect(attachedMomentLines(undefined)).toEqual([]);
  });

  it('appends the moment title, figures, value, full text and polarity rule', () => {
    const moment = MOMENT_CARDS.find((card) => card.id === SINGLE_MOMENT_ID)!;
    const lines = attachedMomentLines(momentSource(moment));

    // The labelled header names the attached card and distinguishes it from the
    // host figure's own facts.
    expect(lines[0]).toBe(`Moment on this slot: ${moment.title}`);

    const content = flatten(lines.join('\n'));
    expect(content).toContain(`Figures: ${figureNameById(moment.figures[0]!)}`);
    expect(content).toContain(`Value: +${moment.value} strength`);
    // The full historical text is present unmodified.
    expect(content).toContain(flatten(moment.text));
    expect(content).toContain(momentPolarityRule(moment.polarity, moment.value, moment.side));
  });

  it('leaves an unattached card’s tooltip byte-identical (regression)', () => {
    const spirit = SPIRITS[0]!;
    // The five detail lines are unchanged by the attached-moment support.
    expect(cardTooltipLines(spiritSource(spirit))).toEqual([
      spirit.name,
      `Dates: ${spirit.dateRange.label}`,
      `Era: ${eraTitleOf(spirit.eraId)}`,
      `Strength: ${spirit.strength}`,
      spirit.summary,
    ]);

    // An unattached stacked card renders exactly as before: passing an empty
    // attached block must equal the default three-block composition.
    const stack: CardStackSummary = {
      members: [
        { name: 'Diarmait Mac Murchada', strength: 2 },
        { name: 'Ruaidrí Ua Conchobair', strength: 3 },
      ],
      totalStrength: 5,
      representativeDeathYear: 1198,
    };
    const stackLines = stackSummaryLines(stack);
    expect(cardTooltipContent(spiritSource(spirit), [], stackLines, [])).toBe(
      cardTooltipContent(spiritSource(spirit), [], stackLines),
    );
  });

  it('places the attached block after the stack summary and before the attribution', () => {
    const spirit = SPIRITS[0]!;
    const stack: CardStackSummary = {
      members: [
        { name: 'Diarmait Mac Murchada', strength: 2 },
        { name: 'Ruaidrí Ua Conchobair', strength: 3 },
      ],
      totalStrength: 5,
      representativeDeathYear: 1198,
    };
    const moment = MOMENT_CARDS.find((card) => card.id === SINGLE_MOMENT_ID)!;
    const attached = attachedMomentLines(momentSource(moment));
    const attribution = ['Portrait: Test Artist (CC BY 4.0)'];
    const lines = cardTooltipLines(
      spiritSource(spirit),
      attribution,
      stackSummaryLines(stack),
      attached,
    );

    const stackStart = lines.indexOf(stackSummaryLines(stack)[0]!);
    const attachedStart = lines.indexOf(attached[0]!);
    const attributionStart = lines.indexOf(attribution[0]!);
    // A blank line separates each block.
    expect(lines[attachedStart - 1]).toBe('');
    expect(lines[attributionStart - 1]).toBe('');
    expect(attachedStart).toBeGreaterThan(stackStart);
    expect(attributionStart).toBeGreaterThan(attachedStart);
  });

  it('keeps every appended block inside the tooltip width budget', () => {
    // The longest shipped moment appended to a real card must wrap rather than
    // overflow the overlay (AC3).
    for (const moment of MOMENT_CARDS) {
      const content = cardTooltipContent(
        spiritSource(SPIRITS[0]!),
        [],
        [],
        attachedMomentLines(momentSource(moment)),
      );
      expectLinesFitBudget(content);
      expect(content).toContain('Moment on this slot:');
    }
  });
});
