#!/usr/bin/env tsx
/**
 * 1916: The Rising — portrait asset pipeline.
 *
 * This script is the single, reproducible gate between the committed portrait
 * manifest (`src/data/portraits.json`) and the committed artwork under
 * `public/assets/games/the-rising/portraits/`. Running it:
 *
 *   1. regenerates the deterministic in-house SVG emblem for every manifest
 *      entry whose `kind` is `emblem` (byte-identical on every run, so the
 *      committed assets never churn);
 *   2. validates that every spirit and adversary id resolves to a manifest
 *      entry, that every referenced asset exists, that every raster portrait is
 *      the canonical 140×190 standard (fit-inside, no distortion), that every
 *      emblem is authored at 140×190, and that every entry carries complete
 *      provenance (source, author, licence, source URL);
 *   3. exits non-zero if any check fails, with an actionable report.
 *
 * It is wired as the `prepare:portraits` npm script. `npm run prepare:portraits`
 * is idempotent: it writes an emblem only when its generated content differs
 * from the file on disk, so a clean re-run produces no diff.
 *
 * Usage:
 *   npm run prepare:portraits             # generate emblems + validate
 *   npm run prepare:portraits -- --check  # validate only (no writes)
 *   npm run prepare:portraits -- --json   # machine-readable report
 *
 * @module scripts/portraits/prepare-portraits
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ADVERSARIES, SPIRITS } from '../../src/TheRisingContent';
import {
  PORTRAIT_MANIFEST,
  PORTRAIT_STANDARD,
  type PortraitManifest,
  type PortraitManifestEntry,
} from '../../src/TheRisingPortraits';
import { generateEmblemSvg } from '../../src/TheRisingEmblem';

/** Repository root, resolved from this script's location. */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** Vite's public root; manifest `asset` paths are relative to this directory. */
const PUBLIC_ROOT = path.join(REPO_ROOT, 'public');

/** The canonical portrait width every asset must honour. */
const REQUIRED_WIDTH = PORTRAIT_STANDARD.width;
/** The canonical portrait height every asset must honour. */
const REQUIRED_HEIGHT = PORTRAIT_STANDARD.height;

/** A single validation failure. */
interface ValidationError {
  /** Machine-readable failure code. */
  readonly code: string;
  /** Human-readable explanation with actionable remediation. */
  readonly message: string;
  /** The card id the failure concerns, where applicable. */
  readonly cardId?: string;
}

/** A card (spirit or adversary) the manifest must cover. */
interface RosterCard {
  readonly cardId: string;
  readonly side: 'spirit' | 'adversary';
  readonly name: string;
  readonly eraId: string;
}

/** The structured report emitted by the script (and by `--json`). */
interface PrepareReport {
  readonly ok: boolean;
  readonly counts: {
    readonly rosterCards: number;
    readonly manifestEntries: number;
    readonly portraits: number;
    readonly emblems: number;
  };
  readonly generated: readonly string[];
  readonly missingFromManifest: readonly string[];
  readonly unknownInManifest: readonly string[];
  readonly errors: readonly ValidationError[];
}

/** Build the roster card list from the shipped content model. */
function rosterCards(): RosterCard[] {
  const cards: RosterCard[] = [];
  for (const spirit of SPIRITS) {
    cards.push({
      cardId: spirit.id,
      side: 'spirit',
      name: spirit.name,
      eraId: spirit.eraId,
    });
  }
  for (const adversary of ADVERSARIES) {
    cards.push({
      cardId: adversary.id,
      side: 'adversary',
      name: adversary.name,
      eraId: adversary.eraId,
    });
  }
  return cards;
}

/** Resolve a manifest asset path to an absolute path under `public/`. */
function assetFile(entry: PortraitManifestEntry): string {
  return path.join(PUBLIC_ROOT, entry.asset);
}

/** True when a provenance field is present and not blank. */
function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Parse the `width`/`height`/`viewBox` of an SVG document. */
function svgDimensions(svg: string): { width: number; height: number } | undefined {
  const openTag = svg.match(/<svg\b[^>]*>/i)?.[0];
  if (!openTag) return undefined;
  const width = Number(openTag.match(/\bwidth="([\d.]+)"/i)?.[1]);
  const height = Number(openTag.match(/\bheight="([\d.]+)"/i)?.[1]);
  const viewBox = openTag.match(/\bviewBox="([^"]+)"/i)?.[1];
  if (!Number.isFinite(width) || !Number.isFinite(height)) return undefined;
  if (viewBox) {
    const parts = viewBox.trim().split(/\s+/).map(Number);
    if (parts.length === 4 && parts[2] !== width) return undefined;
    if (parts.length === 4 && parts[3] !== height) return undefined;
  }
  return { width, height };
}

/** The committed portrait manifest document, relative to the repo root. */
const MANIFEST_FILE = 'src/data/portraits.json';

/**
 * Reconcile the committed manifest with the live roster.
 *
 * The roster can grow between releases (for example the 22→66 spirit/adversary
 * expansion): rather than fail on every new id, the prepare script appends a
 * deterministic in-house emblem entry for any roster card with no artwork yet.
 * Sourced portrait entries are never rewritten, and re-running adds nothing, so
 * reconciliation is idempotent (AC6). A `--check` run is read-only and reports
 * the drift instead.
 *
 * @param entries The committed manifest entries.
 * @param cards The live roster cards.
 * @returns The reconciled entries and the ids that were added.
 */
function reconcileManifest(
  entries: readonly PortraitManifestEntry[],
  cards: readonly RosterCard[],
): { entries: PortraitManifestEntry[]; added: string[] } {
  const known = new Set(entries.map((entry) => `${entry.side}:${entry.cardId}`));
  const added: PortraitManifestEntry[] = [];
  for (const card of cards) {
    if (known.has(`${card.side}:${card.cardId}`)) continue;
    added.push({
      cardId: card.cardId,
      side: card.side,
      kind: 'emblem',
      asset: `assets/games/the-rising/portraits/${card.side}-${card.cardId}.svg`,
      source: 'In-house (CC0 emblem)',
      author: 'Tableau Card Engine',
      licence: 'CC0-1.0',
      sourceUrl: 'https://github.com/TheWizardsCode/tce-the-rising',
    });
    known.add(`${card.side}:${card.cardId}`);
  }
  return {
    entries: added.length > 0 ? [...entries, ...added] : [...entries],
    added: added.map((entry) => entry.cardId),
  };
}

/** Persist the reconciled manifest, preserving the committed 2-space format. */
function writeManifest(entries: readonly PortraitManifestEntry[]): void {
  const document: PortraitManifest = {
    standard: PORTRAIT_MANIFEST.standard,
    entries,
  };
  fs.writeFileSync(
    path.join(REPO_ROOT, MANIFEST_FILE),
    JSON.stringify(document, null, 2) + '\n',
    'utf-8',
  );
}

/**
 *
 * Writes only when the generated content differs from the file on disk, which
 * keeps `prepare:portraits` idempotent (AC6). Returns the card ids it wrote.
 */
function generateEmblems(
  entries: readonly PortraitManifestEntry[],
  cards: ReadonlyMap<string, RosterCard>,
): string[] {
  const written: string[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'emblem') continue;
    const card = cards.get(`${entry.side}:${entry.cardId}`);
    if (!card) continue; // unreported here; completeness validation catches it.
    const svg = generateEmblemSvg({
      cardId: entry.cardId,
      name: card.name,
      eraId: card.eraId,
      side: card.side,
    });
    const file = assetFile(entry);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : '';
    if (existing !== svg) {
      fs.writeFileSync(file, svg, 'utf-8');
      written.push(entry.cardId);
    }
  }
  return written;
}

/** Validate the manifest and every referenced asset against the contract. */
async function validate(
  entries: readonly PortraitManifestEntry[],
  cards: readonly RosterCard[],
): Promise<{ errors: ValidationError[]; missing: string[]; unknown: string[] }> {
  const errors: ValidationError[] = [];
  const cardByKey = new Map(cards.map((card) => [`${card.side}:${card.cardId}`, card]));
  const entryByKey = new Map(entries.map((entry) => [`${entry.side}:${entry.cardId}`, entry]));

  const missing = cards
    .filter((card) => !entryByKey.has(`${card.side}:${card.cardId}`))
    .map((card) => `${card.side}:${card.cardId}`);
  for (const key of missing) {
    errors.push({
      code: 'missing-entry',
      message: `No portrait manifest entry for "${key}"; run "npm run prepare:portraits" to reconcile it.`,
    });
  }

  const unknown = entries
    .filter((entry) => !cardByKey.has(`${entry.side}:${entry.cardId}`))
    .map((entry) => `${entry.side}:${entry.cardId}`);
  for (const key of unknown) {
    errors.push({
      code: 'unknown-entry',
      message: `Manifest entry "${key}" does not match any spirit or adversary id.`,
    });
  }

  for (const entry of entries) {
    const label = `"${entry.cardId}"`;

    if (entry.kind !== 'portrait' && entry.kind !== 'emblem') {
      errors.push({
        code: 'invalid-kind',
        message: `Entry ${label} has kind "${String(entry.kind)}"; expected "portrait" or "emblem".`,
        cardId: entry.cardId,
      });
    }

    if (!isNonEmpty(entry.asset) || path.isAbsolute(entry.asset) || entry.asset.startsWith('..')) {
      errors.push({
        code: 'invalid-asset-path',
        message: `Entry ${label} has asset path "${String(entry.asset)}"; it must be relative to public/.`,
        cardId: entry.cardId,
      });
      continue;
    }
    if (!entry.asset.startsWith('assets/')) {
      errors.push({
        code: 'invalid-asset-path',
        message: `Entry ${label} asset path "${entry.asset}" must live under public/assets/.`,
        cardId: entry.cardId,
      });
    }

    for (const field of ['source', 'author', 'licence', 'sourceUrl'] as const) {
      if (!isNonEmpty(entry[field])) {
        errors.push({
          code: 'incomplete-provenance',
          message: `Entry ${label} has an empty "${field}" provenance field.`,
          cardId: entry.cardId,
        });
      }
    }

    const card = cardByKey.get(`${entry.side}:${entry.cardId}`);
    if (!card) {
      // Already reported as an unknown entry above; skip further per-entry
      // checks that need the roster card metadata.
      continue;
    }

    const file = assetFile(entry);
    if (!fs.existsSync(file)) {
      errors.push({
        code: 'missing-asset',
        message: `Entry ${label} references "${entry.asset}", which does not exist; run "npm run prepare:portraits".`,
        cardId: entry.cardId,
      });
      continue;
    }

    if (entry.kind === 'emblem') {
      const svg = fs.readFileSync(file, 'utf-8');
      const dims = svgDimensions(svg);
      if (!dims) {
        errors.push({
          code: 'invalid-emblem',
          message: `Emblem ${label} ("${entry.asset}") has no readable width/height/viewBox.`,
          cardId: entry.cardId,
        });
      } else if (dims.width !== REQUIRED_WIDTH || dims.height !== REQUIRED_HEIGHT) {
        errors.push({
          code: 'wrong-dimensions',
          message: `Emblem ${label} is ${dims.width}×${dims.height}; expected ${REQUIRED_WIDTH}×${REQUIRED_HEIGHT}.`,
          cardId: entry.cardId,
        });
      }
    } else {
      const meta = await sharp(file).metadata();
      if (meta.width !== REQUIRED_WIDTH || meta.height !== REQUIRED_HEIGHT) {
        errors.push({
          code: 'wrong-dimensions',
          message: `Portrait ${label} is ${meta.width ?? '?'}×${meta.height ?? '?'}; expected ${REQUIRED_WIDTH}×${REQUIRED_HEIGHT}.`,
          cardId: entry.cardId,
        });
      }
    }
  }

  return { errors, missing, unknown };
}

/** Run the pipeline and print (or return) the report. */
async function main(argv: readonly string[]): Promise<number> {
  const checkOnly = argv.includes('--check');
  const json = argv.includes('--json');

  const cards = rosterCards();
  const cardByKey = new Map(cards.map((card) => [`${card.side}:${card.cardId}`, card]));
  const reconciled = reconcileManifest(PORTRAIT_MANIFEST.entries, cards);
  // Default mode keeps the committed manifest in step with the roster; a
  // `--check` run is read-only, so it validates the *committed* manifest and
  // reports any drift as a missing-entry validation error.
  const entries = checkOnly ? PORTRAIT_MANIFEST.entries : reconciled.entries;

  if (!checkOnly && reconciled.added.length > 0) {
    writeManifest(entries);
  }

  const generated = checkOnly ? [] : generateEmblems(entries, cardByKey);
  const { errors, missing, unknown } = await validate(entries, cards);

  const report: PrepareReport = {
    ok: errors.length === 0,
    counts: {
      rosterCards: cards.length,
      manifestEntries: entries.length,
      portraits: entries.filter((entry) => entry.kind === 'portrait').length,
      emblems: entries.filter((entry) => entry.kind === 'emblem').length,
    },
    generated,
    missingFromManifest: missing,
    unknownInManifest: unknown,
    errors,
  };

  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    const lines: string[] = [];
    lines.push('Portrait asset pipeline');
    lines.push('=======================');
    lines.push(`Roster cards:        ${report.counts.rosterCards}`);
    lines.push(`Manifest entries:    ${report.counts.manifestEntries}`);
    lines.push(`  portraits:         ${report.counts.portraits}`);
    lines.push(`  emblems:           ${report.counts.emblems}`);
    lines.push(`Emblems generated:   ${generated.length}${generated.length > 0 ? ` (${generated.join(', ')})` : ''}`);
    if (missing.length > 0) lines.push(`Missing from manifest: ${missing.join(', ')}`);
    if (unknown.length > 0) lines.push(`Unknown in manifest:   ${unknown.join(', ')}`);
    if (errors.length > 0) {
      lines.push('');
      lines.push(`✗ ${errors.length} validation error(s):`);
      for (const error of errors) lines.push(`  - [${error.code}] ${error.message}`);
    } else {
      lines.push('');
      lines.push('✓ Portrait manifest is valid: all roster cards resolve to a');
      lines.push(`  committed ${REQUIRED_WIDTH}×${REQUIRED_HEIGHT} asset with complete provenance.`);
    }
    process.stdout.write(lines.join('\n') + '\n');
  }

  return report.ok ? 0 : 1;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(`prepare-portraits failed: ${String(error)}\n`);
    process.exitCode = 1;
  });
