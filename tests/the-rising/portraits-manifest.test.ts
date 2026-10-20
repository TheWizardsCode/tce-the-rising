/**
 * 1916: The Rising — portrait manifest and asset pipeline tests
 * (RISE-0MVFXTHP400081MO).
 *
 * These are behavioural assertions on the committed manifest and on the
 * artwork it references — not source-text greps. They prove that:
 *
 *   - every spirit and adversary id resolves to exactly one manifest entry
 *     (AC1);
 *   - every referenced asset exists on disk, is the canonical 140×190 portrait
 *     standard and carries complete provenance (AC2, AC3, AC5);
 *   - the manifest shape is sound: `kind ∈ {portrait, emblem}`, asset paths are
 *     relative to `public/`, and the declared standard is 140×190 (AC5);
 *   - the deterministic emblem generator is idempotent and the committed
 *     emblem assets already match a fresh generation, so running
 *     `prepare:portraits` produces no churn (AC6);
 *   - the public lookup helpers resolve a card id to its entry, asset URL and
 *     per-card texture key (the contract the scene preload consumes).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { ADVERSARIES, SPIRITS } from '../../src/TheRisingContent';
import {
  PORTRAIT_MANIFEST,
  PORTRAIT_STANDARD,
  PORTRAIT_TEXTURE_PREFIX,
  portraitAssetPath,
  portraitEntry,
  portraitTextureKey,
  type PortraitManifestEntry,
} from '../../src/TheRisingPortraits';
import {
  EMBLEM_ERA_COLOURS,
  EMBLEM_HEIGHT,
  EMBLEM_WIDTH,
  emblemInitials,
  generateEmblemSvg,
} from '../../src/TheRisingEmblem';

/** Repository-relative file for a manifest asset path (relative to `public/`). */
function publicFile(assetPath: string): string {
  return path.resolve(process.cwd(), 'public', assetPath);
}

/** The card ids the manifest must cover: every spirit and every adversary. */
const SPIRIT_IDS = SPIRITS.map((spirit) => spirit.id);
const ADVERSARY_IDS = ADVERSARIES.map((adversary) => adversary.id);
const ALL_CARD_IDS = [...SPIRIT_IDS, ...ADVERSARY_IDS];

/** Display name + era for a card id, from the roster. */
function cardMeta(cardId: string): { name: string; eraId: string } {
  const spirit = SPIRITS.find((candidate) => candidate.id === cardId);
  if (spirit) return { name: spirit.name, eraId: spirit.eraId };
  const adversary = ADVERSARIES.find((candidate) => candidate.id === cardId);
  if (adversary) return { name: adversary.name, eraId: adversary.eraId };
  throw new Error(`unknown card id ${cardId}`);
}

/** Read an SVG's width/height from its opening tag. */
function svgSize(svg: string): { width: number; height: number } {
  const openTag = svg.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const width = Number(openTag.match(/\bwidth="([\d.]+)"/i)?.[1]);
  const height = Number(openTag.match(/\bheight="([\d.]+)"/i)?.[1]);
  const viewBox = openTag.match(/\bviewBox="([^"]+)"/i)?.[1] ?? '';
  const parts = viewBox.trim().split(/\s+/).map(Number);
  expect(parts.slice(0, 2)).toEqual([0, 0]);
  return { width, height };
}

/** Every manifest entry, once, for reuse across the suites. */
const ENTRIES: readonly PortraitManifestEntry[] = PORTRAIT_MANIFEST.entries;
const ENTRY_IDS = ENTRIES.map((entry) => entry.cardId);

describe('Portrait manifest — completeness (AC1, AC5)', () => {
  it('maps every one of the 22 spirits and 22 adversaries to exactly one entry', () => {
    expect(SPIRIT_IDS).toHaveLength(22);
    expect(ADVERSARY_IDS).toHaveLength(22);
    expect(ALL_CARD_IDS).toHaveLength(44);
    expect(ENTRIES).toHaveLength(44);

    for (const cardId of ALL_CARD_IDS) {
      const matches = ENTRIES.filter((entry) => entry.cardId === cardId);
      expect(matches, `expected exactly one manifest entry for "${cardId}"`).toHaveLength(1);
    }
  });

  it('has no duplicate or unknown card ids', () => {
    expect(new Set(ENTRY_IDS).size).toBe(ENTRIES.length);
    const roster = new Set(ALL_CARD_IDS);
    for (const entry of ENTRIES) {
      expect(roster.has(entry.cardId), `unknown card id "${entry.cardId}"`).toBe(true);
    }
  });

  it('declares the roster side for each entry', () => {
    for (const entry of ENTRIES) {
      const isSpirit = SPIRIT_IDS.includes(entry.cardId);
      expect(entry.side, `side for "${entry.cardId}"`).toBe(isSpirit ? 'spirit' : 'adversary');
    }
  });
});

describe('Portrait manifest — shape (AC1, AC5)', () => {
  it('declares the canonical 140×190 portrait standard', () => {
    expect(PORTRAIT_MANIFEST.standard).toEqual({ width: 140, height: 190 });
    expect(PORTRAIT_STANDARD).toEqual({ width: 140, height: 190 });
  });

  it('uses only the portrait and emblem kinds', () => {
    for (const entry of ENTRIES) {
      expect(['portrait', 'emblem'], `kind for "${entry.cardId}"`).toContain(entry.kind);
    }
  });

  it('stores every asset path relative to public/ under assets/', () => {
    for (const entry of ENTRIES) {
      expect(path.isAbsolute(entry.asset), `absolute asset path for "${entry.cardId}"`).toBe(false);
      expect(entry.asset.startsWith('assets/'), `asset path for "${entry.cardId}"`).toBe(true);
      expect(entry.asset.includes('..'), `traversal in asset path for "${entry.cardId}"`).toBe(false);
    }
  });

  it('uses the side-qualified portrait-standard file naming', () => {
    for (const entry of ENTRIES) {
      const expectedExt = entry.kind === 'emblem' ? 'svg' : 'png';
      expect(entry.asset, `asset path for "${entry.cardId}"`).toBe(
        `assets/games/the-rising/portraits/${entry.side}-${entry.cardId}.${expectedExt}`,
      );
    }
  });
});

describe('Portrait manifest — provenance (AC2, AC5)', () => {
  it('records non-empty source, author, licence and source URL for every entry', () => {
    for (const entry of ENTRIES) {
      const label = `"${entry.cardId}"`;
      expect(entry.source.trim(), `source for ${label}`).not.toBe('');
      expect(entry.author.trim(), `author for ${label}`).not.toBe('');
      expect(entry.licence.trim(), `licence for ${label}`).not.toBe('');
      expect(entry.sourceUrl.trim(), `source URL for ${label}`).not.toBe('');
    }
  });

  it('attributes sourced portraits to a public-domain or CC0 licence', () => {
    for (const entry of ENTRIES.filter((candidate) => candidate.kind === 'portrait')) {
      expect(entry.licence.toLowerCase(), `licence for "${entry.cardId}"`).toMatch(
        /public domain|cc0|pd-us|no restrictions/,
      );
      expect(entry.sourceUrl, `source URL for "${entry.cardId}"`).toMatch(/^https?:\/\//);
    }
  });

  it('records in-house emblems as original CC0 artwork', () => {
    const emblems = ENTRIES.filter((entry) => entry.kind === 'emblem');
    expect(emblems.length, 'at least one emblem exercises the fallback path').toBeGreaterThan(0);
    for (const entry of emblems) {
      expect(entry.licence).toBe('CC0-1.0');
      expect(entry.source.toLowerCase()).toContain('in-house');
      expect(entry.author).toBe('Tableau Card Engine');
    }
  });
});

describe('Portrait assets — existence and dimensions (AC2, AC3, AC5)', () => {
  it('resolves every referenced asset on disk', () => {
    for (const entry of ENTRIES) {
      const file = publicFile(entry.asset);
      expect(fs.existsSync(file), `missing asset ${entry.asset}`).toBe(true);
    }
  });

  it('normalises every raster portrait to the 140×190 standard', async () => {
    for (const entry of ENTRIES.filter((candidate) => candidate.kind === 'portrait')) {
      const meta = await sharp(publicFile(entry.asset)).metadata();
      expect(
        { width: meta.width, height: meta.height },
        `dimensions of ${entry.asset}`,
      ).toEqual({ width: 140, height: 190 });
    }
  });

  it('authors every emblem SVG at the 140×190 standard with a matching viewBox', () => {
    for (const entry of ENTRIES.filter((candidate) => candidate.kind === 'emblem')) {
      const svg = fs.readFileSync(publicFile(entry.asset), 'utf-8');
      expect(svgSize(svg), `dimensions of ${entry.asset}`).toEqual({
        width: 140,
        height: 190,
      });
    }
  });
});

describe('Emblem generator — determinism and fallback artwork (AC3, AC6)', () => {
  it('produces a byte-identical SVG for identical inputs', () => {
    const spec = { cardId: 'strongbow', name: 'Strongbow', eraId: 'norman-lordship' };
    expect(generateEmblemSvg(spec)).toBe(generateEmblemSvg(spec));
  });

  it('varies the artwork between figures', () => {
    const a = generateEmblemSvg({
      cardId: 'strongbow',
      name: 'Strongbow',
      eraId: 'norman-lordship',
    });
    const b = generateEmblemSvg({
      cardId: 'william-marshal',
      name: 'William Marshal',
      eraId: 'norman-lordship',
    });
    expect(a).not.toBe(b);
  });

  it('authors emblems at the 140×190 portrait standard', () => {
    const svg = generateEmblemSvg({
      cardId: 'art-macmurrough-kavanagh',
      name: 'Art Mac Murrough Kavanagh',
      eraId: 'gaelic-resurgence',
    });
    expect(svgSize(svg)).toEqual({ width: EMBLEM_WIDTH, height: EMBLEM_HEIGHT });
  });

  it('colours the emblem with its era palette', () => {
    const svg = generateEmblemSvg({
      cardId: 'art-macmurrough-kavanagh',
      name: 'Art Mac Murrough Kavanagh',
      eraId: 'gaelic-resurgence',
    });
    expect(svg).toContain(EMBLEM_ERA_COLOURS['gaelic-resurgence'].light);
    expect(svg).toContain(EMBLEM_ERA_COLOURS['gaelic-resurgence'].dark);
  });

  it('embosses a deterministic figure monogram, skipping name particles and ordinals', () => {
    expect(emblemInitials('Art Mac Murrough Kavanagh')).toBe('AMM');
    expect(emblemInitials('Henry II of England')).toBe('HIE');
    expect(emblemInitials('Wolfe Tone')).toBe('WT');
    expect(emblemInitials('Strongbow')).toBe('S');
    expect(emblemInitials('Richard de Clare, 2nd Earl of Pembroke')).toBe('RCE');
  });

  it('matches the committed emblem files, so regeneration produces no churn', () => {
    const emblems = ENTRIES.filter((entry) => entry.kind === 'emblem');
    for (const entry of emblems) {
      const { name, eraId } = cardMeta(entry.cardId);
      const generated = generateEmblemSvg({ cardId: entry.cardId, name, eraId });
      const committed = fs.readFileSync(publicFile(entry.asset), 'utf-8');
      expect(committed, `committed emblem ${entry.asset} is stale`).toBe(generated);
    }
  });
});

describe('Portrait lookup helpers (AC4 loading contract)', () => {
  it('resolves a card id to its manifest entry', () => {
    const entry = portraitEntry('patrick-pearse');
    expect(entry?.cardId).toBe('patrick-pearse');
    expect(entry?.side).toBe('spirit');
    expect(portraitEntry('not-a-card')).toBeUndefined();
  });

  it('resolves a public-relative asset path for the scene preload', () => {
    const entry = portraitEntry('patrick-pearse');
    expect(entry).toBeDefined();
    expect(portraitAssetPath('patrick-pearse')).toBe(entry!.asset);
    expect(portraitAssetPath('patrick-pearse')?.startsWith('/')).toBe(false);
    expect(portraitAssetPath('not-a-card')).toBeUndefined();
  });

  it('derives a stable per-card texture key', () => {
    expect(portraitTextureKey('patrick-pearse')).toBe('portrait-patrick-pearse');
    expect(portraitTextureKey('helga')).toBe(PORTRAIT_TEXTURE_PREFIX + 'helga');
  });
});
