/**
 * 1916: The Rising — in-game portrait attribution (RISE-0MVN32I6U009KUQU).
 *
 * `src/data/portraits.json` is the single source of truth for portrait
 * provenance and `public/assets/CREDITS.md` is its human-readable mirror, but
 * until now nothing in the running game surfaced any of it: a player who
 * wondered where a likeness came from had to leave the game and read the
 * repository. This module derives the in-game credit from the manifest, so the
 * card tooltip and the repository can never drift — re-sourcing a portrait
 * (`RISE-0MVN327BK0037UST`) is a data-only change.
 *
 * Every credit string therefore comes from {@link portraitEntry}; the only
 * literals here are the labels (`Source:`, `Author:`, `Licence:`,
 * `Portrait URL:`, `Origin:`). The module is renderer-free so the derivation
 * is unit-testable without Phaser (matching {@link TheRisingPortraits} and
 * {@link TheRisingCardTooltip}).
 *
 * **What counts as the source (producer decision, 2026-10-27).** An in-game
 * credit must point at the **original source of the artwork** — for a sourced
 * portrait, the verifiable archive record (`sourceUrl`); for an in-house
 * emblem there is no external source, so the tooltip says so explicitly
 * instead of citing the project's repository or a generator reference. A
 * repository URL is metadata for maintainers, not an artwork source, and it is
 * never presented to the player as one.
 *
 * **Display-only unescaping (RISE-0MVWXYWWR0090DEZ).** The stored manifest URL
 * is canonical and always percent-encoded. When rendered in the tooltip's
 * `Portrait URL:` line the value is percent-decoded for display, so a player
 * reads `.../File:Hugh_O'Neill,_1608.jpg` instead of
 * `.../File:Hugh_O%27Neill,_1608.jpg`. The raw field
 * ({@link PortraitAttribution.sourceUrl}) and the manifest itself are never
 * rewritten. Decoding is safe: malformed sequences render the original string
 * unchanged.
 *
 * @module TheRisingAttribution
 */

import { portraitEntry, type PortraitKind, type PortraitSide } from './TheRisingPortraits';

/**
 * The labels each attribution line carries.
 *
 * English literals, matching the rest of the game: this repository ships no
 * i18n layer, and the manifest's values are proper nouns that are never
 * translated.
 */
export const ATTRIBUTION_LABELS = {
  source: 'Source:',
  author: 'Author:',
  licence: 'Licence:',
  sourceUrl: 'Portrait URL:',
  origin: 'Origin:',
} as const;

/**
 * The explicit origin statement an emblem card's tooltip shows in place of a
 * `Portrait URL` line.
 *
 * The emblem is original in-house CC0 artwork with no external source, so the
 * credit states that plainly rather than presenting the project repository as
 * the artwork's origin (producer decision, 2026-10-27: "the attribution is to
 * the github repo, we want it to the original source").
 */
export const EMBLEM_ORIGIN_STATEMENT =
  'Original in-house artwork created for this project (no external source)';

/**
 * One card's portrait attribution, derived from the portrait manifest.
 *
 * Every field is the manifest's own value (never a copy written by hand), so a
 * re-sourced portrait changes the tooltip with no code change.
 */
export interface PortraitAttribution {
  /** Whether the artwork is a sourced likeness or an in-house emblem. */
  readonly kind: PortraitKind;
  /** Where the likeness came from (archive or institution). */
  readonly source: string;
  /** Painter, photographer, archive department or `Tableau Card Engine`. */
  readonly author: string;
  /** Licence statement, e.g. `Public domain` or `CC0-1.0`. */
  readonly licence: string;
  /**
   * The artwork's original source record: the verifiable archive URL for a
   * sourced portrait, or the project repository (a generator reference) for
   * an in-house emblem. This is the **canonical, percent-encoded** value from
   * the manifest — never decoded. Only `portrait` attributions render it as a
   * `Portrait URL` line using {@link displayUrl} for human-readable display;
   * emblem cards show {@link EMBLEM_ORIGIN_STATEMENT} instead, because a
   * repository is a metadata location, not the original source of original
   * artwork.
   */
  readonly sourceUrl: string;
  /**
   * The labelled lines to append to the card tooltip, in order.
   *
   * Sourced portraits carry four lines — `Source:`, `Author:`, `Licence:`,
   * `Portrait URL:` — ending in the archive record. Emblem cards carry four
   * lines too — `Source:`, `Author:`, `Licence:`, `Origin:` — where the
   * origin line states the artwork is original in-house work with no
   * external source, so a credit is never blank and no repository URL is
   * presented as an artwork source.
   *
   * Unwrapped on purpose: the tooltip composer
   * ({@link import('./TheRisingCardTooltip').cardTooltipContent}) wraps every
   * line — including these — to the tooltip's own width budget, so there is one
   * wrapping rule rather than two.
   */
  readonly lines: readonly string[];
}

/**
 * Decode a manifest URL for display in the tooltip.
 *
 * The stored manifest value is always percent-encoded (the canonical archive
 * record), but players find `Hugh O'Neill` easier to read than
 * `Hugh O%27Neill`. This function decodes percent-encoding for display only —
 * it never modifies the canonical field.
 *
 * On malformed input (e.g. a stray `%` or incomplete sequence) it falls back
 * to the original string unchanged; it never throws.
 *
 * @param url The percent-encoded manifest URL.
 * @returns The decoded string for display, or the original on decode failure.
 */
export function displayUrl(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

/**
 * Derive a card's portrait attribution from the manifest.
 *
 * The lookup is keyed by **side + card id** (`portraitEntry`), because one
 * figure appears in both decks.
 *
 * @param cardId A spirit or adversary id.
 * @param side Which deck the card belongs to.
 * @returns The attribution, or `undefined` when the manifest has no entry for
 *   the card (no credit is invented: the tooltip simply omits the block).
 */
export function portraitAttribution(
  cardId: string,
  side: PortraitSide,
): PortraitAttribution | undefined {
  const entry = portraitEntry(cardId, side);
  if (!entry) return undefined;
  const base = {
    kind: entry.kind,
    source: entry.source,
    author: entry.author,
    licence: entry.licence,
    sourceUrl: entry.sourceUrl,
  };
  if (entry.kind === 'emblem') {
    return {
      ...base,
      lines: [
        `${ATTRIBUTION_LABELS.source} ${entry.source}`,
        `${ATTRIBUTION_LABELS.author} ${entry.author}`,
        `${ATTRIBUTION_LABELS.licence} ${entry.licence}`,
        `${ATTRIBUTION_LABELS.origin} ${EMBLEM_ORIGIN_STATEMENT}`,
      ],
    };
  }
  return {
    ...base,
    lines: [
      `${ATTRIBUTION_LABELS.source} ${entry.source}`,
      `${ATTRIBUTION_LABELS.author} ${entry.author}`,
      `${ATTRIBUTION_LABELS.licence} ${entry.licence}`,
      `${ATTRIBUTION_LABELS.sourceUrl} ${displayUrl(entry.sourceUrl)}`,
    ],
  };
}
