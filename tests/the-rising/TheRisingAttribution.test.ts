/**
 * 1916: The Rising — in-game portrait attribution (RISE-0MVN32I6U009KUQU).
 *
 * The card tooltip carries a manifest-derived credit block so a player can see
 * where every likeness came from without leaving the game. These are
 * behavioural assertions on the pure {@link TheRisingAttribution} derivation
 * and on the text the tooltip actually paints (via
 * {@link cardTooltipContent}):
 *
 *   - AC1/AC3: for every manifest entry — and for every spirit and
 *     adversary id in the shipped roster — the tooltip's source/author/licence
 *     match `src/data/portraits.json` field for field, so the two cannot drift;
 *   - AC2: emblem cards show the explicit in-house CC0 attribution, never a
 *     blank or suppressed credit, and state that the artwork is original
 *     in-house work;
 *   - AC4: a sourced portrait's full `sourceUrl` reaches the player (the DOM
 *     tooltip is not interactive, so it is rendered — and wrapped — as text
 *     rather than dropped), **percent-decoded for display** so `%27` reads as
 *     `'` and `%C3%A9` as `é` while the canonical `sourceUrl` field stays raw
 *     (RISE-0MVWXYWWR0090DEZ), while an emblem never presents a repository URL
 *     as the artwork's source (producer review, 2026-10-27);
 *   - AC3: malformed percent-encoding renders the original string unchanged,
 *     never throws and never blanks the URL line;
 *   - AC5: the longest real values (source 58, author 53, raw URL 177
 *     characters) render without clipping or overflow at the tooltip's width
 *     budget.
 */
import { describe, expect, it } from 'vitest';
import {
  ATTRIBUTION_LABELS,
  EMBLEM_ORIGIN_STATEMENT,
  displayUrl,
  portraitAttribution,
  type PortraitAttribution,
} from '../../src/TheRisingAttribution';
import {
  PORTRAIT_MANIFEST,
  type PortraitManifestEntry,
  type PortraitSide,
} from '../../src/TheRisingPortraits';
import {
  CARD_TOOLTIP_CHAR_WIDTH_PX,
  CARD_TOOLTIP_MAX_WIDTH_PX,
  adversaryTooltipSource,
  cardTooltipContent,
  spiritTooltipSource,
  tooltipCharsPerLine,
  wrapTooltipText,
  type TooltipWidthBudget,
} from '../../src/TheRisingCardTooltip';
import { ADVERSARIES, ROSTER } from '../../src/TheRisingContent';

/** The shipped manifest entries, one per spirit/adversary card. */
const ENTRIES: readonly PortraitManifestEntry[] = PORTRAIT_MANIFEST.entries;

/** Collapse wrapped tooltip text to single-spaced prose. */
function flatten(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Strip every whitespace character (a wrapped URL rejoins into itself). */
function unspace(text: string): string {
  return text.replace(/\s+/g, '');
}

/** The era title the renderer resolves for a card. */
function eraTitleOf(eraId: string): string {
  return ROSTER.eras.find((era) => era.id === eraId)?.title ?? eraId;
}

/**
 * The tooltip text a card paints, attribution included — exactly the way the
 * renderer composes it for that side of the deck.
 */
function cardTooltip(entry: PortraitManifestEntry): string {
  const attribution = portraitAttribution(entry.cardId, entry.side);
  if (entry.side === 'spirit') {
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === entry.cardId);
    if (!spirit) throw new Error(`roster is missing spirit ${entry.cardId}`);
    return cardTooltipContent(
      spiritTooltipSource(spirit, eraTitleOf(spirit.eraId)),
      attribution?.lines ?? [],
    );
  }
  const adversary = ADVERSARIES.find((candidate) => candidate.id === entry.cardId);
  if (!adversary) throw new Error(`roster is missing adversary ${entry.cardId}`);
  return cardTooltipContent(
    adversaryTooltipSource(adversary, eraTitleOf(adversary.eraId)),
    attribution?.lines ?? [],
  );
}

/** Every painted tooltip line must fit the tooltip's own width budget. */
function expectLinesFitBudget(content: string): void {
  const limit = tooltipCharsPerLine();
  for (const line of content.split('\n')) {
    expect(line.length, `line "${line}" overflows the tooltip budget`).toBeLessThanOrEqual(limit);
  }
}

/** The attribution for an entry, asserting it resolves. */
function attributionOf(entry: PortraitManifestEntry): PortraitAttribution {
  const attribution = portraitAttribution(entry.cardId, entry.side);
  expect(attribution, `no attribution for ${entry.side} ${entry.cardId}`).toBeTruthy();
  return attribution!;
}

describe('portraitAttribution — manifest-derived credit (AC1/AC3)', () => {
  it('derives source, author, licence and sourceUrl for every manifest entry', () => {
    expect(ENTRIES.length).toBe(ROSTER.spirits.length + ADVERSARIES.length);
    for (const entry of ENTRIES) {
      // The record is the manifest's own: only the rendered lines differ by
      // kind (a sourced portrait cites its archive URL; an emblem states that
      // its original artwork has no external source).
      expect(attributionOf(entry), `${entry.side} ${entry.cardId}`).toMatchObject({
        kind: entry.kind,
        source: entry.source,
        author: entry.author,
        licence: entry.licence,
        sourceUrl: entry.sourceUrl,
      });
      const lines = [
        `${ATTRIBUTION_LABELS.source} ${entry.source}`,
        `${ATTRIBUTION_LABELS.author} ${entry.author}`,
        `${ATTRIBUTION_LABELS.licence} ${entry.licence}`,
      ];
      if (entry.kind === 'portrait') {
        // The rendered URL line is decoded for human-readable display; the
        // `sourceUrl` field (asserted above) stays the raw manifest value.
        lines.push(`${ATTRIBUTION_LABELS.sourceUrl} ${displayUrl(entry.sourceUrl)}`);
      } else {
        lines.push(`${ATTRIBUTION_LABELS.origin} ${EMBLEM_ORIGIN_STATEMENT}`);
      }
      expect(attributionOf(entry).lines, `${entry.side} ${entry.cardId}`).toEqual(lines);
    }
  });

  it('resolves an attribution for every spirit and adversary id in the roster', () => {
    for (const spirit of ROSTER.spirits) {
      expect(portraitAttribution(spirit.id, 'spirit'), `spirit ${spirit.id}`).toBeTruthy();
    }
    for (const adversary of ADVERSARIES) {
      expect(portraitAttribution(adversary.id, 'adversary'), `adversary ${adversary.id}`).toBeTruthy();
    }
    expect(ROSTER.spirits.length + ADVERSARIES.length).toBe(ENTRIES.length);
  });

  it('keys the lookup by side as well as id', () => {
    // Every shipped card id is unique across the decks (the two Ormond figures
    // carry distinct ids — RISE-0MVMX6BP8003JFMG), so each (id, side) pair
    // resolves to its own record and the opposite side resolves nothing at all.
    const keys = ENTRIES.map((entry) => `${entry.side}:${entry.cardId}`);
    expect(new Set(keys).size).toBe(ENTRIES.length);

    for (const entry of ENTRIES) {
      const attribution = portraitAttribution(entry.cardId, entry.side);
      expect(attribution, `${entry.side} ${entry.cardId}`).toBeDefined();
      expect(attribution!.sourceUrl, `${entry.side} ${entry.cardId}`).toBe(entry.sourceUrl);
      expect(attribution!.kind, `${entry.side} ${entry.cardId}`).toBe(entry.kind);

      const otherSide: PortraitSide = entry.side === 'spirit' ? 'adversary' : 'spirit';
      // A side the card does not belong to never borrows the other side's credit.
      expect(
        portraitAttribution(entry.cardId, otherSide),
        `${entry.cardId} must not resolve on the ${otherSide} side`,
      ).toBeUndefined();
    }
  });

  it('never invents a credit for an unmapped card', () => {
    expect(portraitAttribution('not-a-real-card', 'spirit')).toBeUndefined();
    expect(portraitAttribution('not-a-real-card', 'adversary')).toBeUndefined();
  });

  it('carries the manifest credit into the tooltip the player reads', () => {
    for (const entry of ENTRIES) {
      const content = flatten(cardTooltip(entry));
      expect(content, `${entry.side} ${entry.cardId} source`).toContain(
        `${ATTRIBUTION_LABELS.source} ${flatten(entry.source)}`,
      );
      expect(content, `${entry.side} ${entry.cardId} author`).toContain(
        `${ATTRIBUTION_LABELS.author} ${flatten(entry.author)}`,
      );
      expect(content, `${entry.side} ${entry.cardId} licence`).toContain(
        `${ATTRIBUTION_LABELS.licence} ${flatten(entry.licence)}`,
      );
    }
  });

  it('renders the attribution block after the card description, as its own labelled lines', () => {
    const entry = ENTRIES[0];
    const spirit = ROSTER.spirits.find((candidate) => candidate.id === entry.cardId)!;
    const eraTitle = eraTitleOf(spirit.eraId);
    const attribution = attributionOf(entry);

    const withoutAttribution = cardTooltipContent(spiritTooltipSource(spirit, eraTitle)).split('\n');
    const withAttribution = cardTooltip(entry).split('\n');
    expect(withAttribution.length).toBeGreaterThan(withoutAttribution.length);

    // The block is appended after the description and ends the tooltip.
    expect(flatten(cardTooltip(entry)).indexOf(flatten(spirit.summary))).toBeLessThan(
      flatten(cardTooltip(entry)).indexOf(ATTRIBUTION_LABELS.source),
    );
    for (const label of [
      ATTRIBUTION_LABELS.source,
      ATTRIBUTION_LABELS.author,
      ATTRIBUTION_LABELS.licence,
      attribution.kind === 'portrait' ? ATTRIBUTION_LABELS.sourceUrl : ATTRIBUTION_LABELS.origin,
    ]) {
      expect(flatten(cardTooltip(entry))).toContain(label);
    }
    expect(attribution.lines.length).toBe(4);
  });
});

describe('portraitAttribution — emblem cards (AC2)', () => {
  it('shows the explicit in-house CC0 credit for every emblem card', () => {
    const emblems = ENTRIES.filter((entry) => entry.kind === 'emblem');
    // The deck is emblems-as-the-exception after the RISE-0MVN327BK0037UST
    // sourcing sweep (it began at 91 emblems and now holds 32: the 31 the
    // sweep left, plus the Pat Nally spirit added by RISE-0MXVURZJ8006UWA7
    // with no public-domain likeness known), so pin the current count and
    // keep the per-card credit assertions below.
    expect(emblems.length).toBe(32);
    for (const entry of emblems) {
      const attribution = attributionOf(entry);
      expect(attribution.kind, `${entry.cardId} kind`).toBe('emblem');
      expect(attribution.source, `${entry.cardId} source`).toBe('In-house (CC0 emblem)');
      expect(attribution.author, `${entry.cardId} author`).toBe('Tableau Card Engine');
      expect(attribution.licence, `${entry.cardId} licence`).toBe('CC0-1.0');
      // The artwork's origin is stated as original in-house work — the credit
      // is never blank, and no repository URL is passed off as a source.
      expect(attribution.lines, `${entry.cardId} lines`).toContain(
        `${ATTRIBUTION_LABELS.origin} ${EMBLEM_ORIGIN_STATEMENT}`,
      );
    }
  });

  it('never renders a blank or suppressed credit line for an emblem card', () => {
    const emblem = ENTRIES.find((entry) => entry.kind === 'emblem')!;
    const lines = attributionOf(emblem).lines;
    expect(lines.length).toBe(4);
    for (const line of lines) {
      // Every line carries an attribution label and a non-empty value.
      expect(line).toMatch(/^(Source|Author|Licence|Origin): \S/);
    }
  });
});

describe('portraitAttribution — original source, not a repository (AC4)', () => {
  it('renders the full, untruncated archive URL for every sourced portrait', () => {
    for (const entry of ENTRIES.filter((candidate) => candidate.kind === 'portrait')) {
      const content = cardTooltip(entry);
      // The DOM overlay is not interactive (pointer-events: none), so the URL
      // is rendered as text — but never dropped, truncated or shortened. It is
      // percent-decoded for display (RISE-0MVWXYWWR0090DEZ).
      expect(unspace(content), `${entry.side} ${entry.cardId} url`).toContain(
        unspace(displayUrl(entry.sourceUrl)),
      );
    }
  });

  it('displays every encoded manifest URL percent-decoded, with no %xx surviving', () => {
    const encoded = ENTRIES.filter((entry) => entry.kind === 'portrait' && entry.sourceUrl.includes('%'));
    // Some of the shipped records carry percent-encoding today; assert the set
    // is non-empty so this test cannot silently pass on a decoder that does
    // nothing when a future manifest drops the escapes.
    expect(encoded.length).toBeGreaterThan(0);
    for (const entry of encoded) {
      const rendered = attributionOf(entry).lines.find((line) =>
        line.startsWith(ATTRIBUTION_LABELS.sourceUrl),
      );
      expect(rendered, `${entry.side} ${entry.cardId} url line`).toBeDefined();
      // No percent-encoded sequence survives into the rendered line.
      expect(rendered, `${entry.side} ${entry.cardId} still encoded`).not.toMatch(
        /%[0-9A-Fa-f]{2}/,
      );
      expect(rendered).toContain(displayUrl(entry.sourceUrl));
      expect(displayUrl(entry.sourceUrl)).not.toBe(entry.sourceUrl);
    }
    // Spot-check the real decode pairs named in the brief.
    expect(displayUrl('https://example.org/File:Hugh_O%27Neill,_1608.jpg')).toBe(
      "https://example.org/File:Hugh_O'Neill,_1608.jpg",
    );
    expect(displayUrl('%C3%A1')).toBe('á');
    expect(displayUrl('%C3%A9')).toBe('é');
    expect(displayUrl('%E2%80%99')).toBe('’');
    expect(displayUrl('%E2%80%93')).toBe('–');
  });

  it('keeps the canonical raw sourceUrl while the rendered line is decoded', () => {
    for (const entry of ENTRIES.filter((candidate) => candidate.kind === 'portrait')) {
      const attribution = attributionOf(entry);
      // The canonical field is the manifest value, untouched by decoding.
      expect(attribution.sourceUrl, `${entry.side} ${entry.cardId}`).toBe(entry.sourceUrl);
    }
  });

  it('never throws and never blanks the URL line for malformed input (AC3)', () => {
    for (const malformed of ['%', '100%_done', '%E0%A4%A', 'http://example.org/a%']) {
      expect(() => displayUrl(malformed), `displayUrl(${malformed})`).not.toThrow();
      expect(displayUrl(malformed), `displayUrl(${malformed})`).toBe(malformed);
    }
  });

  it('never presents a repository URL as the source of an emblem card', () => {
    for (const entry of ENTRIES.filter((candidate) => candidate.kind === 'emblem')) {
      const content = flatten(cardTooltip(entry));
      // Producer review (2026-10-27): the credit used to end with the project's
      // GitHub URL, which is not the original source of original artwork.
      expect(content, `${entry.side} ${entry.cardId}`).not.toContain(ATTRIBUTION_LABELS.sourceUrl);
      expect(content.toLowerCase(), `${entry.side} ${entry.cardId}`).not.toContain('http');
      expect(content, `${entry.side} ${entry.cardId} origin`).toContain(
        `${ATTRIBUTION_LABELS.origin} ${EMBLEM_ORIGIN_STATEMENT}`,
      );
    }
  });

  it('rejoins a wrapped URL into exactly the decoded display value', () => {
    const longest = ENTRIES.reduce((longest, entry) =>
      entry.sourceUrl.length > longest.sourceUrl.length ? entry : longest,
    );
    expect(longest.sourceUrl.length).toBe(177);
    // The wrapped text is the decoded display value, not the raw manifest URL.
    const decoded = displayUrl(longest.sourceUrl);
    const wrapped = wrapTooltipText(`${ATTRIBUTION_LABELS.sourceUrl} ${decoded}`);
    expect(wrapped.length).toBeGreaterThan(1);
    expect(unspace(wrapped.join(''))).toBe(
      unspace(`${ATTRIBUTION_LABELS.sourceUrl} ${decoded}`),
    );
    // The label is never stranded on a line of its own: the first line carries
    // the start of the URL.
    expect(wrapped[0]).toContain(decoded.slice(0, 20));
  });

  it('breaks a bare URL only at separators, never mid path segment', () => {
    const longest = ENTRIES.reduce((longest, entry) =>
      entry.sourceUrl.length > longest.sourceUrl.length ? entry : longest,
    );
    const decoded = displayUrl(longest.sourceUrl);
    const wrapped = wrapTooltipText(decoded);
    expect(wrapped.length).toBeGreaterThan(2);
    // Every non-final line ends where a browser would break a URL.
    for (const line of wrapped.slice(0, -1)) {
      expect(['/', '?', '_', '&', '-', '.']).toContain(line[line.length - 1]);
    }
    expect(unspace(wrapped.join(''))).toBe(decoded);
    expectLinesFitBudget(wrapped.join('\n'));
  });
});

describe('portraitAttribution — longest real values (AC5)', () => {
  it('wraps the longest source, author and URL inside the tooltip budget', () => {
    const longestSource = ENTRIES.reduce((a, b) => (b.source.length > a.source.length ? b : a));
    const longestAuthor = ENTRIES.reduce((a, b) => (b.author.length > a.author.length ? b : a));
    const longestUrl = ENTRIES.reduce((a, b) =>
      displayUrl(b.sourceUrl).length > displayUrl(a.sourceUrl).length ? b : a,
    );

    expect(longestSource.source.length).toBe(58);
    expect(longestAuthor.author.length).toBe(53);
    expect(longestUrl.sourceUrl.length).toBe(177);

    for (const entry of [longestSource, longestAuthor, longestUrl]) {
      expectLinesFitBudget(cardTooltip(entry));
    }
  });

  it('fits the budget for every shipped card, not just the worst cases', () => {
    for (const entry of ENTRIES) {
      expectLinesFitBudget(cardTooltip(entry));
    }
  });

  it('derives the wrapping from the width budget, so a wider tooltip wraps less', () => {
    const widest = ENTRIES.reduce((a, b) =>
      displayUrl(b.sourceUrl).length > displayUrl(a.sourceUrl).length ? b : a,
    );
    const line = `${ATTRIBUTION_LABELS.sourceUrl} ${displayUrl(widest.sourceUrl)}`;
    const narrow = wrapTooltipText(line).length;
    const wideBudget: TooltipWidthBudget = {
      maxWidthPx: CARD_TOOLTIP_MAX_WIDTH_PX * 3,
      charWidthPx: CARD_TOOLTIP_CHAR_WIDTH_PX,
    };
    const wide = wrapTooltipText(line, wideBudget).length;
    expect(wide).toBeLessThan(narrow);
  });

  it('keeps the attribution block legible at the smallest supported viewport', () => {
    // The tooltip is a fixed-position overlay capped at 320 CSS px, so its
    // width budget — and therefore the wrapped line count — is independent of
    // the 1280×720 design viewport and the 900×700 test viewport. What the
    // smallest viewport *does* constrain is height: the block adds at most the
    // four labelled lines plus wrapping, which must stay a small fraction of a
    // 700 px-tall window.
    const worst = ENTRIES.reduce((a, b) =>
      displayUrl(b.sourceUrl).length > displayUrl(a.sourceUrl).length ? b : a,
    );
    const content = cardTooltip(worst);
    const lines = content.split('\n');
    const lineHeightPx = 16;
    expect(lines.length * lineHeightPx).toBeLessThanOrEqual(700 / 2);
  });
});
