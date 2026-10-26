/**
 * 1916: The Rising — CREDITS/manifest parity (RISE-0MVFXTLVA0085W9Q AC2).
 *
 * `public/assets/CREDITS.md` is the human-readable attribution record;
 * `src/data/portraits.json` is the machine-readable source of truth. This test
 * parses the portrait table in CREDITS.md and asserts that every manifest
 * entry has a matching credit line with the same source, author and licence —
 * so no asset can ship without a credit and the two records cannot drift.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PORTRAIT_MANIFEST, type PortraitManifestEntry } from '../../src/TheRisingPortraits';

const CREDITS_PATH = path.resolve(process.cwd(), 'public/assets/CREDITS.md');

/** A parsed portrait credit row. */
interface CreditRow {
  readonly cardId: string;
  readonly side: string;
  readonly kind: string;
  readonly asset: string;
  readonly source: string;
  readonly author: string;
  readonly licence: string;
}

/** Strip surrounding markdown backticks and trim whitespace. */
function clean(value: string): string {
  return value.trim().replace(/^`|`$/g, '').trim();
}

/** Parse the `Spirit and adversary portraits` table out of CREDITS.md. */
function parsePortraitCredits(): CreditRow[] {
  const lines = fs.readFileSync(CREDITS_PATH, 'utf-8').split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === '## Spirit and adversary portraits');
  expect(start, 'CREDITS.md is missing the portrait section').toBeGreaterThanOrEqual(0);

  const rows: CreditRow[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (line.startsWith('## ')) break;
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    // Skip the header row and the |---| separator row.
    if (cells.length < 7) continue;
    if (cells[0] === 'Card id' || /^-+$/.test(cells[0].replace(/:/g, ''))) continue;
    rows.push({
      cardId: clean(cells[0]),
      side: clean(cells[1]),
      kind: clean(cells[2]),
      asset: clean(cells[3]),
      source: clean(cells[4]),
      author: clean(cells[5]),
      licence: clean(cells[6]),
    });
  }
  return rows;
}

const ROWS = parsePortraitCredits();
const ROW_BY_KEY = new Map(ROWS.map((row) => [`${row.side}:${row.cardId}`, row]));

/** The manifest entries this suite checks. */
const ENTRIES: readonly PortraitManifestEntry[] = PORTRAIT_MANIFEST.entries;

describe('CREDITS.md portrait section (AC1, AC2)', () => {
  it('lists a credit row for every manifest entry', () => {
    expect(ROWS).toHaveLength(ENTRIES.length);
    for (const entry of ENTRIES) {
      const row = ROW_BY_KEY.get(`${entry.side}:${entry.cardId}`);
      expect(row, `no credit row for ${entry.side}:${entry.cardId}`).toBeDefined();
    }
  });

  it('records the same asset, kind, source, author and licence as the manifest', () => {
    for (const entry of ENTRIES) {
      const row = ROW_BY_KEY.get(`${entry.side}:${entry.cardId}`)!;
      const assetName = entry.asset.split('/').pop();
      expect(row.asset, `asset for ${entry.cardId}`).toBe(assetName);
      expect(row.kind, `kind for ${entry.cardId}`).toBe(entry.kind);
      expect(row.source, `source for ${entry.cardId}`).toBe(entry.source);
      expect(row.author, `author for ${entry.cardId}`).toBe(entry.author);
      expect(row.licence, `licence for ${entry.cardId}`).toBe(entry.licence);
    }
  });

  it('credits in-house emblems as original CC0 artwork', () => {
    const emblems = ROWS.filter((row) => row.kind === 'emblem');
    expect(emblems.length).toBeGreaterThan(0);
    for (const row of emblems) {
      expect(row.licence).toBe('CC0-1.0');
      expect(row.source.toLowerCase()).toContain('in-house');
    }
  });

  it('has no credit row without a manifest entry (no orphan credits)', () => {
    const manifestKeys = new Set(ENTRIES.map((entry) => `${entry.side}:${entry.cardId}`));
    for (const row of ROWS) {
      expect(manifestKeys.has(`${row.side}:${row.cardId}`), `orphan credit ${row.side}:${row.cardId}`).toBe(true);
    }
  });
});
