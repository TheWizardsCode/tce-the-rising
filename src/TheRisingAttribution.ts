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
 * `Portrait URL:`). The module is renderer-free so the derivation is
 * unit-testable without Phaser (matching {@link TheRisingPortraits} and
 * {@link TheRisingCardTooltip}).
 *
 * @module TheRisingAttribution
 */

import { portraitEntry, type PortraitSide } from './TheRisingPortraits';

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
} as const;

/**
 * One card's portrait attribution, derived from the portrait manifest.
 *
 * Every field is the manifest's own value (never a copy written by hand), so a
 * re-sourced portrait changes the tooltip with no code change.
 */
export interface PortraitAttribution {
  /** Where the likeness/emblem came from (archive, institution or `In-house …`). */
  readonly source: string;
  /** Painter, photographer, archive department or `Tableau Card Engine`. */
  readonly author: string;
  /** Licence statement, e.g. `Public domain` or `CC0-1.0`. */
  readonly licence: string;
  /** The verifiable archive record (or the project repository for emblems). */
  readonly sourceUrl: string;
  /**
   * The labelled lines to append to the card tooltip, in order:
   * `Source:`, `Author:`, `Licence:`, `Portrait URL:`.
   *
   * Unwrapped on purpose: the tooltip composer
   * ({@link import('./TheRisingCardTooltip').cardTooltipContent}) wraps every
   * line — including these — to the tooltip's own width budget, so there is one
   * wrapping rule rather than two.
   */
  readonly lines: readonly string[];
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
  return {
    source: entry.source,
    author: entry.author,
    licence: entry.licence,
    sourceUrl: entry.sourceUrl,
    lines: [
      `${ATTRIBUTION_LABELS.source} ${entry.source}`,
      `${ATTRIBUTION_LABELS.author} ${entry.author}`,
      `${ATTRIBUTION_LABELS.licence} ${entry.licence}`,
      `${ATTRIBUTION_LABELS.sourceUrl} ${entry.sourceUrl}`,
    ],
  };
}
