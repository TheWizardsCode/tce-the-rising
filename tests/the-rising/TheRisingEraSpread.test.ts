/**
 * Unit tests for the pure era-spread model (RISE-0MW2VD29600339WM).
 *
 * `src/TheRisingEraSpread.ts` derives per-era-chapter, per-deck card counts
 * from the live exports (`ERAS`, `SPIRITS`, `ADVERSARIES`) and evaluates the
 * rule "each era chapter's count is within ±1 card of that deck's mean
 * (`deckSize / eraCount`)". Every live-data expectation here is derived from
 * `SPIRITS.length` / `ADVERSARIES.length` / `ERAS.length` — never a literal
 * deck size or per-chapter count, so the assertions stay valid whichever
 * values the shipped data carries. Boundary cases use small hand-checkable
 * synthetic decks so the arithmetic is transparent.
 */

import { describe, expect, it } from 'vitest';
import {
  ERA_SPREAD_ALLOWANCE,
  SPREAD_TOLERANCE,
  computeDeckSpread,
  computeSpread,
  deriveSpreadTarget,
} from '../../src/TheRisingEraSpread';
import { ADVERSARIES, ERAS, SPIRITS, type Era } from '../../src/TheRisingContent';

/** A minimal era chapter for fixtures. */
function era(id: string): Era {
  return { id, title: `Era ${id}`, from: 1000, to: 2000, description: '', spiritIds: [] };
}

/** A deck of cards, `[eraId, count]` pairs, with cards in the given chapters. */
function deck(chunks: ReadonlyArray<readonly [eraId: string, count: number]>): Array<{ eraId: string }> {
  const cards: Array<{ eraId: string }> = [];
  for (const [eraId, count] of chunks) {
    for (let i = 0; i < count; i += 1) {
      cards.push({ eraId });
    }
  }
  return cards;
}

/** The expected per-chapter count derived straight from the live deck list. */
function liveCount(eraId: string, list: ReadonlyArray<{ readonly eraId: string }>): number {
  return list.filter((card) => card.eraId === eraId).length;
}

describe('deriveSpreadTarget (helper)', () => {
  it('derives mean = deckSize / eraCount and the ±1 tolerance', () => {
    const target = deriveSpreadTarget(SPIRITS.length, ERAS.length);
    expect(target.deckSize).toBe(SPIRITS.length);
    expect(target.eraCount).toBe(ERAS.length);
    expect(target.mean).toBe(SPIRITS.length / ERAS.length);
    expect(target.tolerance).toBe(SPREAD_TOLERANCE);
  });

  it('yields a fractional mean when the deck does not divide evenly', () => {
    const target = deriveSpreadTarget(10, 3);
    expect(target.mean).toBeCloseTo(10 / 3, 10);
    expect(target.tolerance).toBe(1);
  });

  it('handles a single-card deck in a single era without degenerate arithmetic', () => {
    const target = deriveSpreadTarget(1, 1);
    expect(target.mean).toBe(1);
    expect(target.tolerance).toBe(1);
  });
});

describe('live exports (both decks, derived arithmetic)', () => {
  it('derives the spirit deck counts from SPIRITS grouped by era', () => {
    const result = computeDeckSpread(SPIRITS, ERAS);
    expect(result.deckSize).toBe(SPIRITS.length);
    expect(result.eraCount).toBe(ERAS.length);
    expect(result.mean).toBe(SPIRITS.length / ERAS.length);
    expect(result.tolerance).toBe(SPREAD_TOLERANCE);
    expect(result.chapters).toHaveLength(ERAS.length);
    for (const chapter of result.chapters) {
      const expected = liveCount(chapter.eraId, SPIRITS);
      expect(chapter.count).toBe(expected);
      expect(chapter.deviation).toBe(expected - result.mean);
      const allowance = ERA_SPREAD_ALLOWANCE[chapter.eraId] ?? 0;
      expect(chapter.allowance).toBe(allowance);
      expect(chapter.pass).toBe(
        Math.abs(expected - result.mean) <= SPREAD_TOLERANCE + allowance,
      );
    }
  });

  it('derives the adversary deck counts from ADVERSARIES grouped by era', () => {
    const result = computeDeckSpread(ADVERSARIES, ERAS);
    expect(result.deckSize).toBe(ADVERSARIES.length);
    expect(result.eraCount).toBe(ERAS.length);
    expect(result.mean).toBe(ADVERSARIES.length / ERAS.length);
    expect(result.tolerance).toBe(SPREAD_TOLERANCE);
    expect(result.chapters).toHaveLength(ERAS.length);
    for (const chapter of result.chapters) {
      const expected = liveCount(chapter.eraId, ADVERSARIES);
      expect(chapter.count).toBe(expected);
      expect(chapter.deviation).toBe(expected - result.mean);
      const allowance = ERA_SPREAD_ALLOWANCE[chapter.eraId] ?? 0;
      expect(chapter.allowance).toBe(allowance);
      expect(chapter.pass).toBe(
        Math.abs(expected - result.mean) <= SPREAD_TOLERANCE + allowance,
      );
    }
  });

  it('the 1:1 pairing invariant: each era holds the same count in both decks', () => {
    const spirits = computeDeckSpread(SPIRITS, ERAS);
    const adversaries = computeDeckSpread(ADVERSARIES, ERAS);
    expect(spirits.deckSize).toBe(adversaries.deckSize);
    for (const chapter of spirits.chapters) {
      const match = adversaries.chapters.find((other) => other.eraId === chapter.eraId);
      expect(match).toBeDefined();
      expect(match?.count).toBe(chapter.count);
    }
  });

  it('computeSpread reports both decks and the overall conjunction', () => {
    const report = computeSpread();
    const spirits = computeDeckSpread(SPIRITS, ERAS);
    const adversaries = computeDeckSpread(ADVERSARIES, ERAS);
    expect(report.spirits).toEqual(spirits);
    expect(report.adversaries).toEqual(adversaries);
    expect(report.spirits.pass).toBe(spirits.chapters.every((c) => c.pass));
    expect(report.adversaries.pass).toBe(adversaries.chapters.every((c) => c.pass));
    expect(report.pass).toBe(spirits.pass && adversaries.pass);
  });
});

describe('authored chapter allowance (ERA_SPREAD_ALLOWANCE)', () => {
  it('allows the Fenians chapter one card beyond the base ±1 band on both decks', () => {
    const report = computeSpread();
    const fenians = 'fenians-land-war-home-rule';
    expect(ERA_SPREAD_ALLOWANCE[fenians]).toBe(1);
    for (const result of [report.spirits, report.adversaries]) {
      const chapter = result.chapters.find((c) => c.eraId === fenians);
      expect(chapter).toBeDefined();
      expect(chapter?.allowance).toBe(1);
      // The chapter is genuinely outside the base band: the allowance is doing
      // the work, not an arithmetic accident.
      expect(Math.abs(chapter!.deviation)).toBeGreaterThan(SPREAD_TOLERANCE);
      expect(Math.abs(chapter!.deviation)).toBeLessThanOrEqual(
        SPREAD_TOLERANCE + chapter!.allowance,
      );
      expect(chapter?.pass).toBe(true);
    }
    expect(report.pass).toBe(true);
  });

  it('leaves every other chapter inside the unrelaxed base ±1 band', () => {
    const report = computeSpread();
    for (const result of [report.spirits, report.adversaries]) {
      for (const chapter of result.chapters) {
        if (chapter.eraId === 'fenians-land-war-home-rule') continue;
        expect(chapter.allowance).toBe(0);
        expect(Math.abs(chapter.deviation), `deviation for ${chapter.eraId}`).toBeLessThanOrEqual(
          SPREAD_TOLERANCE,
        );
      }
    }
  });

  it('teeth: an unallowed chapter at the allowed chapter\'s deviation still fails', () => {
    // 14 cards over 3 eras → mean 4.67; 'a' holds 6 → deviation +1.33, while
    // 'b' and 'c' each hold 4 → deviation -0.67. Allowed +1 → passes; without
    // the allowance the same chapter fails the base ±1 band.
    const eras = [era('a'), era('b'), era('c')];
    const counts = deck([['a', 6], ['b', 4], ['c', 4]]);
    const allowed = computeDeckSpread(counts, eras, { a: 1 });
    const unallowed = computeDeckSpread(counts, eras, {});
    expect(allowed.chapters[0].deviation).toBeCloseTo(6 - 14 / 3, 10);
    expect(allowed.chapters[0].allowance).toBe(1);
    expect(allowed.chapters[0].pass).toBe(true);
    expect(allowed.pass).toBe(true);
    expect(unallowed.chapters[0].allowance).toBe(0);
    expect(unallowed.chapters[0].pass).toBe(false);
    expect(unallowed.pass).toBe(false);
  });

  it('teeth: an allowed chapter one card past its allowance fails', () => {
    // 24 cards over 4 eras → mean 6; 'a' holds 9 → deviation +3, past ±1 + 1,
    // while 'b', 'c' and 'd' each hold 5 → deviation -1 (inside the base band).
    const eras = [era('a'), era('b'), era('c'), era('d')];
    const result = computeDeckSpread(deck([['a', 9], ['b', 5], ['c', 5], ['d', 5]]), eras, {
      a: 1,
    });
    expect(result.chapters[0].allowance).toBe(1);
    expect(result.chapters[0].deviation).toBeCloseTo(3, 10);
    expect(result.chapters[0].pass).toBe(false);
    expect(result.chapters[1].pass).toBe(true);
    expect(result.pass).toBe(false);
  });

  it('teeth: the shipped decks fail when the authored allowance is withheld', () => {
    const report = computeSpread();
    const strictSpirits = computeDeckSpread(SPIRITS, ERAS, {});
    const strictAdversaries = computeDeckSpread(ADVERSARIES, ERAS, {});
    expect(report.pass).toBe(true);
    expect(strictSpirits.pass).toBe(false);
    expect(strictAdversaries.pass).toBe(false);
  });
});

describe('boundary cases (synthetic fixtures)', () => {
  it('passes a chapter exactly at the tolerance edge (±1 deviation)', () => {
    // 8 cards over 2 eras → mean 4; counts 5 / 3 → deviations +1 / −1.
    const eras = [era('a'), era('b')];
    const result = computeDeckSpread(deck([['a', 5], ['b', 3]]), eras);
    expect(result.mean).toBe(4);
    expect(result.chapters[0]).toMatchObject({ eraId: 'a', count: 5, deviation: 1, pass: true });
    expect(result.chapters[1]).toMatchObject({ eraId: 'b', count: 3, deviation: -1, pass: true });
    expect(result.pass).toBe(true);
  });

  it('fails a chapter one card over the mean when that exceeds the tolerance', () => {
    // 8 cards over 2 eras → mean 4; counts 6 / 2 → deviations +2 / −2.
    const eras = [era('a'), era('b')];
    const result = computeDeckSpread(deck([['a', 6], ['b', 2]]), eras);
    expect(result.chapters[0]).toMatchObject({ eraId: 'a', count: 6, deviation: 2, pass: false });
    expect(result.chapters[1]).toMatchObject({ eraId: 'b', count: 2, deviation: -2, pass: false });
    expect(result.pass).toBe(false);
  });

  it('passes a chapter one card over a fractional mean (still within ±1)', () => {
    // 10 cards over 3 eras → mean 3.33; counts 4 / 3 / 3 → deviations +0.67 / −0.33.
    const eras = [era('a'), era('b'), era('c')];
    const result = computeDeckSpread(deck([['a', 4], ['b', 3], ['c', 3]]), eras);
    expect(result.mean).toBeCloseTo(10 / 3, 10);
    expect(result.chapters[0].deviation).toBeCloseTo(4 - 10 / 3, 10);
    expect(result.chapters.every((c) => c.pass)).toBe(true);
    expect(result.pass).toBe(true);
  });

  it('fails a chapter one card under a fractional mean (beyond the tolerance)', () => {
    // 10 cards over 3 eras → mean 3.33; counts 5 / 3 / 2 → deviation +1.67 / −1.33.
    const eras = [era('a'), era('b'), era('c')];
    const result = computeDeckSpread(deck([['a', 5], ['b', 3], ['c', 2]]), eras);
    expect(result.chapters[2].deviation).toBeCloseTo(2 - 10 / 3, 10);
    expect(result.chapters[2].pass).toBe(false);
    expect(result.pass).toBe(false);
  });

  it('rejects an empty chapter (no cards)', () => {
    // 4 cards over 2 eras → mean 2; chapter 'a' holds 0 → deviation −2.
    const eras = [era('a'), era('b')];
    const result = computeDeckSpread(deck([['b', 4]]), eras);
    expect(result.chapters[0]).toMatchObject({ eraId: 'a', count: 0, deviation: -2, pass: false });
    expect(result.pass).toBe(false);
  });

  it('passes a single-card deck in a single era without degeneracy', () => {
    const result = computeDeckSpread(deck([['a', 1]]), [era('a')]);
    expect(result.deckSize).toBe(1);
    expect(result.eraCount).toBe(1);
    expect(result.mean).toBe(1);
    expect(result.chapters[0]).toMatchObject({ eraId: 'a', count: 1, deviation: 0, pass: true });
    expect(result.pass).toBe(true);
  });

  it('covers every era chapter exactly once, in ERAS order', () => {
    const result = computeDeckSpread(SPIRITS, ERAS);
    expect(result.chapters.map((c) => c.eraId)).toEqual(ERAS.map((e) => e.id));
  });
});

describe('era-spread guard — committed data plus fixture teeth (RISE-0MW2VEAQG005RXR2)', () => {
  it('asserts the shipped spirit deck satisfies the ±1 rule (committed data)', () => {
    const report = computeSpread();
    expect(report.spirits.pass).toBe(true);
    // Expectations derive from the live exports — never a literal deck size or count.
    expect(report.spirits.deckSize).toBe(SPIRITS.length);
    expect(report.spirits.eraCount).toBe(ERAS.length);
    expect(report.spirits.mean).toBe(SPIRITS.length / ERAS.length);
    expect(report.spirits.tolerance).toBe(SPREAD_TOLERANCE);
  });

  it('asserts the shipped adversary deck satisfies the ±1 rule (committed data)', () => {
    const report = computeSpread();
    expect(report.adversaries.pass).toBe(true);
    expect(report.adversaries.deckSize).toBe(ADVERSARIES.length);
    expect(report.adversaries.eraCount).toBe(ERAS.length);
    expect(report.adversaries.mean).toBe(ADVERSARIES.length / ERAS.length);
    expect(report.adversaries.tolerance).toBe(SPREAD_TOLERANCE);
  });

  it('asserts the shipped decks jointly pass the combined guard (committed data)', () => {
    expect(computeSpread().pass).toBe(true);
  });

  it('rejects a spirit-like deck when one chapter sits more than 1 over the mean', () => {
    // 6 cards over 3 eras → mean 2; chapter 'a' holds 4 → deviation +2.
    const eras = [era('a'), era('b'), era('c')];
    const result = computeDeckSpread(deck([['a', 4], ['b', 1], ['c', 1]]), eras);
    expect(result.mean).toBe(2);
    expect(result.chapters[0]).toMatchObject({ eraId: 'a', count: 4, deviation: 2, pass: false });
    expect(result.pass).toBe(false);
  });

  it('rejects an adversary-like deck when one chapter sits more than 1 over the mean', () => {
    // 5 cards over 3 eras → mean 5/3; chapter 'a' holds 3 → deviation +4/3.
    const eras = [era('a'), era('b'), era('c')];
    const result = computeDeckSpread(deck([['a', 3], ['b', 1], ['c', 1]]), eras);
    expect(result.mean).toBeCloseTo(5 / 3, 6);
    expect(result.chapters[0].pass).toBe(false);
    expect(result.chapters[1].pass).toBe(true);
    expect(result.chapters[2].pass).toBe(true);
    expect(result.pass).toBe(false);
  });

  it('rejects a spirit-like deck with an empty chapter', () => {
    // 6 cards over 3 eras → mean 2; chapter 'c' holds none → deviation −2.
    const eras = [era('a'), era('b'), era('c')];
    const result = computeDeckSpread(deck([['a', 3], ['b', 3]]), eras);
    expect(result.chapters[2]).toMatchObject({ eraId: 'c', count: 0, deviation: -2, pass: false });
    expect(result.pass).toBe(false);
  });

  it('rejects an adversary-like deck with an empty chapter', () => {
    // 8 cards over 4 eras → mean 2; chapter 'c' holds none → deviation −2.
    const eras = [era('a'), era('b'), era('c'), era('d')];
    const result = computeDeckSpread(deck([['a', 3], ['b', 3], ['d', 2]]), eras);
    expect(result.mean).toBe(2);
    expect(result.chapters[2]).toMatchObject({ eraId: 'c', count: 0, deviation: -2, pass: false });
    expect(result.pass).toBe(false);
  });

  it('evaluates the two decks independently — a failing deck is caught on its own side', () => {
    const eras = [era('a'), era('b')];
    // 6 cards over 2 eras → mean 3; a 3 / b 3 → deviations 0 → passes.
    const spirits = computeDeckSpread(deck([['a', 3], ['b', 3]]), eras);
    // 6 cards over 2 eras → mean 3; a 5 / b 1 → deviations ±2 → fails.
    const adversaries = computeDeckSpread(deck([['a', 5], ['b', 1]]), eras);
    expect(spirits.pass).toBe(true);
    expect(adversaries.pass).toBe(false);
  });
});
