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
  EMBLEM_HEIGHT,
  EMBLEM_WIDTH,
  emblemInitials,
  generateEmblemSvg,
} from '../../src/TheRisingEmblem';
import { eraCardColours } from '../../src/TheRisingEraPalette';

/** Repository-relative file for a manifest asset path (relative to `public/`). */
function publicFile(assetPath: string): string {
  return path.resolve(process.cwd(), 'public', assetPath);
}

/** The card ids the manifest must cover: every spirit and every adversary. */
const SPIRIT_IDS = SPIRITS.map((spirit) => spirit.id);
const ADVERSARY_IDS = ADVERSARIES.map((adversary) => adversary.id);
const ALL_CARD_IDS = [...SPIRIT_IDS, ...ADVERSARY_IDS];

/** Display name + era for a (side, card id), from the roster. */
function cardMeta(
  cardId: string,
  side: 'spirit' | 'adversary',
): { name: string; eraId: string } {
  const source = side === 'spirit' ? SPIRITS : ADVERSARIES;
  const card = source.find((candidate) => candidate.id === cardId);
  if (!card) throw new Error(`unknown ${side} id ${cardId}`);
  return { name: card.name, eraId: card.eraId };
}

/** The composite (side, id) key the manifest uses. */
function entryKey(entry: { side: string; cardId: string }): string {
  return `${entry.side}:${entry.cardId}`;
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
const ENTRY_KEYS = ENTRIES.map((entry) => entryKey(entry));
/** The composite keys the roster requires, one per (side, id). */
const ROSTER_KEYS = [
  ...SPIRIT_IDS.map((id) => `spirit:${id}`),
  ...ADVERSARY_IDS.map((id) => `adversary:${id}`),
];

describe('Portrait manifest — completeness (AC1, AC5)', () => {
  it('maps every spirit and adversity id in the roster to exactly one entry', () => {
    // The roster is authoritative: the manifest must cover exactly the cards
    // the game ships today (22→66 per side over the epic, so this is derived
    // rather than hard-coded).
    expect(SPIRIT_IDS.length).toBeGreaterThanOrEqual(22);
    expect(ADVERSARY_IDS.length).toBeGreaterThanOrEqual(22);
    expect(ALL_CARD_IDS).toHaveLength(SPIRIT_IDS.length + ADVERSARY_IDS.length);
    expect(ENTRIES).toHaveLength(ROSTER_KEYS.length);

    for (const key of ROSTER_KEYS) {
      const matches = ENTRIES.filter((entry) => entryKey(entry) === key);
      expect(matches, `expected exactly one manifest entry for "${key}"`).toHaveLength(1);
    }
  });

  it('has no duplicate or unknown (side, id) keys', () => {
    expect(new Set(ENTRY_KEYS).size).toBe(ENTRIES.length);
    const roster = new Set(ROSTER_KEYS);
    for (const entry of ENTRIES) {
      expect(roster.has(entryKey(entry)), `unknown card "${entryKey(entry)}"`).toBe(true);
    }
  });

  it('keys entries by side as well as id, so a lookup never crosses decks', () => {
    // Shipped ids are unique across the two decks (`validateAdversaries`
    // rejects a spirit/adversary collision as `id-collides-with-spirit`), so
    // there is no shipped figure to disambiguate. The side key is still load
    // bearing: it is what makes a spirit lookup and an adversary lookup
    // independent, and it keeps the key space unambiguous should a future
    // collision ever reach the manifest.
    expect(SPIRIT_IDS.filter((id) => ADVERSARY_IDS.includes(id))).toEqual([]);

    const spiritId = SPIRIT_IDS[0]!;
    const adversaryId = ADVERSARY_IDS[0]!;

    const spirit = portraitEntry(spiritId, 'spirit');
    expect(spirit, `missing spirit portrait for "${spiritId}"`).toBeDefined();
    expect(spirit!.side).toBe('spirit');
    expect(spirit!.cardId).toBe(spiritId);

    const adversary = portraitEntry(adversaryId, 'adversary');
    expect(adversary, `missing adversary portrait for "${adversaryId}"`).toBeDefined();
    expect(adversary!.side).toBe('adversary');
    expect(adversary!.cardId).toBe(adversaryId);

    // The same id read from the other deck does not resolve to this entry.
    expect(portraitEntry(spiritId, 'adversary')).toBeUndefined();
    expect(portraitEntry(adversaryId, 'spirit')).toBeUndefined();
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
    const spec = {
      cardId: 'strongbow',
      name: 'Strongbow',
      eraId: 'norman-lordship',
      side: 'adversary',
    } as const;
    expect(generateEmblemSvg(spec)).toBe(generateEmblemSvg(spec));
  });

  it('varies the artwork between figures', () => {
    const a = generateEmblemSvg({
      cardId: 'strongbow',
      name: 'Strongbow',
      eraId: 'norman-lordship',
      side: 'adversary',
    });
    const b = generateEmblemSvg({
      cardId: 'william-marshal',
      name: 'William Marshal',
      eraId: 'norman-lordship',
      side: 'adversary',
    });
    expect(a).not.toBe(b);
  });

  it('authors emblems at the 140×190 portrait standard', () => {
    const svg = generateEmblemSvg({
      cardId: 'art-macmurrough-kavanagh',
      name: 'Art Mac Murrough Kavanagh',
      eraId: 'gaelic-resurgence',
      side: 'spirit',
    });
    expect(svgSize(svg)).toEqual({ width: EMBLEM_WIDTH, height: EMBLEM_HEIGHT });
  });

  it('colours the emblem with its side palette, tinting per side', () => {
    // Same era, different side → a spirit emblem uses the era's green and an
    // adversary emblem the era's orange (AC4/AC6 of RISE-0MVPX79RN004Y01L).
    const eraId = 'gaelic-resurgence';
    const spirit = generateEmblemSvg({
      cardId: 'art-macmurrough-kavanagh',
      name: 'Art Mac Murrough Kavanagh',
      eraId,
      side: 'spirit',
    });
    const adversary = generateEmblemSvg({
      cardId: 'william-marshal',
      name: 'William Marshal',
      eraId,
      side: 'adversary',
    });
    expect(spirit).toContain(eraCardColours(eraId, 'spirit').light);
    expect(spirit).toContain(eraCardColours(eraId, 'spirit').dark);
    expect(adversary).toContain(eraCardColours(eraId, 'adversary').light);
    expect(adversary).toContain(eraCardColours(eraId, 'adversary').dark);
    expect(spirit).not.toContain(eraCardColours(eraId, 'adversary').light);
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
      const { name, eraId } = cardMeta(entry.cardId, entry.side);
      const generated = generateEmblemSvg({ cardId: entry.cardId, name, eraId, side: entry.side });
      const committed = fs.readFileSync(publicFile(entry.asset), 'utf-8');
      expect(committed, `committed emblem ${entry.asset} is stale`).toBe(generated);
    }
  });
});

describe('Portrait lookup helpers (AC4 loading contract)', () => {
  it('resolves a (side, card id) to its manifest entry', () => {
    const entry = portraitEntry('patrick-pearse', 'spirit');
    expect(entry?.cardId).toBe('patrick-pearse');
    expect(entry?.side).toBe('spirit');
    expect(portraitEntry('patrick-pearse', 'adversary')).toBeUndefined();
    expect(portraitEntry('not-a-card', 'spirit')).toBeUndefined();
  });

  it('resolves a public-relative asset path for the scene preload', () => {
    const entry = portraitEntry('patrick-pearse', 'spirit');
    expect(entry).toBeDefined();
    expect(portraitAssetPath('patrick-pearse', 'spirit')).toBe(entry!.asset);
    expect(portraitAssetPath('patrick-pearse', 'spirit')?.startsWith('/')).toBe(false);
    expect(portraitAssetPath('not-a-card', 'spirit')).toBeUndefined();
  });

  it('derives a stable, side-qualified per-card texture key', () => {
    expect(portraitTextureKey('patrick-pearse', 'spirit')).toBe(
      'portrait-spirit-patrick-pearse',
    );
    expect(portraitTextureKey('patrick-pearse', 'adversary')).toBe(
      'portrait-adversary-patrick-pearse',
    );
    expect(portraitTextureKey('helga', 'spirit')).toBe(PORTRAIT_TEXTURE_PREFIX + 'spirit-helga');
  });
});
