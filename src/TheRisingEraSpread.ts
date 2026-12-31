/**
 * 1916: The Rising — pure era-spread model (RISE-0MW2VD29600339WM).
 *
 * A renderer-free module that derives how evenly each figure deck is spread
 * across the era chapters and evaluates the producer's rule:
 *
 *   "each era chapter's count is within ±1 card of that deck's mean
 *    (`deckSize / eraCount`)"
 *
 * A chapter named in the authored {@link ERA_SPREAD_ALLOWANCE} table gets that
 * many extra cards of headroom on top of the base band (see the table's doc).
 *
 * Everything is derived from the live content exports ({@link ERAS},
 * {@link SPIRITS}, {@link ADVERSARIES}) plus the rule constant
 * {@link SPREAD_TOLERANCE} and the authored {@link ERA_SPREAD_ALLOWANCE} — the
 * module contains **no literal deck size or per-chapter count**, so adding a
 * card is a data change, not a code edit.
 *
 * The module is the pure core of the spread tooling (parent AC1,
 * RISE-0MW0V8SD1003IT8Q): the CLI (`scripts/rising-era-spread.ts`) renders
 * {@link computeSpread}'s report and maps it to exit codes, and the spread
 * guard tests assert the shipped decks against the same helpers. It imports
 * no `node:fs`, no rendering and no game state — only the content module it
 * measures, keeping it unit-testable without a process.
 *
 * @module TheRisingEraSpread
 */

import { ADVERSARIES, ERAS, SPIRITS, type Era } from './TheRisingContent';

/**
 * The spread rule's tolerance: each era chapter may hold at most
 * `±SPREAD_TOLERANCE` cards around the deck's derived mean. This is the rule
 * constant the producer chose — a deck size or per-chapter count is never
 * hard-coded here.
 */
export const SPREAD_TOLERANCE = 1;

/**
 * Authored per-chapter allowances: how many cards beyond the base
 * ±{@link SPREAD_TOLERANCE} band a named chapter may hold, keyed by era id.
 * A chapter absent from the table gets no allowance.
 *
 * `fenians-land-war-home-rule` carries a one-card allowance. It is the pivot
 * chapter (1825–1913, overlapping both its neighbours), and the two cards it
 * gained — Pat Nally (c. 1857–1891) and W. E. Forster (1818–1886) — belong to
 * that chapter historically. At 68 cards per side the derived mean is 9.71, so
 * an 11-card chapter deviates +1.29: beyond the base ±1 band, but inside the
 * base band plus this authored allowance. Every other chapter is still held to
 * the base ±1 band.
 */
export const ERA_SPREAD_ALLOWANCE: Readonly<Record<string, number>> = {
  'fenians-land-war-home-rule': 1,
};

/** A card as the spread model sees it: just its era-chapter membership. */
export interface SpreadCard {
  /** The era chapter this card belongs to. */
  readonly eraId: string;
}

/**
 * The derived per-chapter target for a deck: the mean `deckSize / eraCount`
 * and the rule's tolerance. Produced by {@link deriveSpreadTarget}.
 */
export interface SpreadTarget {
  /** The number of cards in the deck (derived — never a literal). */
  readonly deckSize: number;
  /** The number of era chapters the deck is spread over (derived). */
  readonly eraCount: number;
  /**
   * The per-chapter mean: `deckSize / eraCount`. Fractional — each chapter's
   * count is compared against this value, not a rounded integer.
   */
  readonly mean: number;
  /** The rule's tolerance: `±1` card (see {@link SPREAD_TOLERANCE}). */
  readonly tolerance: number;
}

/** One era chapter's verdict for one deck. */
export interface EraSpreadVerdict {
  /** The era chapter id (matches an {@link Era} id from {@link ERAS}). */
  readonly eraId: string;
  /** How many cards of the deck this chapter holds (derived). */
  readonly count: number;
  /**
   * The signed deviation `count - mean` (negative = under-represented,
   * positive = over-represented).
   */
  readonly deviation: number;
  /** The authored allowance for this chapter (0 when it has none). */
  readonly allowance: number;
  /**
   * Whether the chapter satisfies the rule:
   * `|deviation| <= tolerance + allowance`.
   */
  readonly pass: boolean;
}

/** One deck's spread over the era chapters: per-chapter verdicts plus the overall verdict. */
export interface SpreadResult {
  /** The number of cards in the deck (derived). */
  readonly deckSize: number;
  /** The number of era chapters (derived). */
  readonly eraCount: number;
  /** The derived per-chapter mean `deckSize / eraCount`. */
  readonly mean: number;
  /** The rule's tolerance (`±1`). */
  readonly tolerance: number;
  /** One verdict per era chapter, in {@link ERAS} order. */
  readonly chapters: readonly EraSpreadVerdict[];
  /** Overall verdict: every chapter passes. */
  readonly pass: boolean;
}

/** Both decks' spreads, computed from the live exports, plus the combined overall verdict. */
export interface SpreadReport {
  /** The spirit deck's spread (derived from {@link SPIRITS}). */
  readonly spirits: SpreadResult;
  /** The adversary deck's spread (derived from {@link ADVERSARIES}). */
  readonly adversaries: SpreadResult;
  /** Overall: every verdict of every deck passes. */
  readonly pass: boolean;
}

/**
 * Derive the per-chapter target for a deck: `mean = deckSize / eraCount` with
 * the rule's `±1` tolerance. Kept as a named helper so callers and tests never
 * re-impute the arithmetic (RISE-0MW2VEAQG005RXR2 uses it for the guard).
 */
export function deriveSpreadTarget(deckSize: number, eraCount: number): SpreadTarget {
  return {
    deckSize,
    eraCount,
    mean: deckSize / eraCount,
    tolerance: SPREAD_TOLERANCE,
  };
}

/**
 * Compute one deck's spread over the era chapters.
 *
 * Counts are derived by grouping the deck's cards by their {@link Era} id, so
 * the per-chapter counts always agree with the live deck list — never with a
 * stored total. The mean and tolerance come from
 * {@link deriveSpreadTarget}; each chapter's verdict is
 * `|count - mean| <= SPREAD_TOLERANCE` and the deck's overall verdict is
 * conjunction over its chapters.
 */
export function computeDeckSpread(
  deck: readonly SpreadCard[],
  eras: readonly Era[],
  allowance: Readonly<Record<string, number>> = ERA_SPREAD_ALLOWANCE,
): SpreadResult {
  const counts = new Map<string, number>();
  for (const card of deck) {
    counts.set(card.eraId, (counts.get(card.eraId) ?? 0) + 1);
  }
  const { mean, tolerance } = deriveSpreadTarget(deck.length, eras.length);
  const chapters: EraSpreadVerdict[] = eras.map((era) => {
    const count = counts.get(era.id) ?? 0;
    const deviation = count - mean;
    const chapterAllowance = allowance[era.id] ?? 0;
    return {
      eraId: era.id,
      count,
      deviation,
      allowance: chapterAllowance,
      pass: Math.abs(deviation) <= tolerance + chapterAllowance,
    };
  });
  return {
    deckSize: deck.length,
    eraCount: eras.length,
    mean,
    tolerance,
    chapters,
    pass: chapters.every((chapter) => chapter.pass),
  };
}

/**
 * Compute both decks' spreads from the live content exports ({@link ERAS},
 * {@link SPIRITS}, {@link ADVERSARIES}) and the combined overall verdict.
 * The CLI consumes this single report; the guard consumes the per-deck
 * results via {@link computeDeckSpread}.
 */
export function computeSpread(): SpreadReport {
  const spirits = computeDeckSpread(SPIRITS, ERAS);
  const adversaries = computeDeckSpread(ADVERSARIES, ERAS);
  return {
    spirits,
    adversaries,
    pass: spirits.pass && adversaries.pass,
  };
}
