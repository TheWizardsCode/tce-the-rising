/**
 * The `instantFaceOff` retirement repository sweep
 * (RISE-0MWZC2GPP0092ANH, parent AC7/AC8 of RISE-0MWZ7P7WC006JTFE).
 *
 * The final slice of the retirement is the *sweep*: after the selector, docs,
 * help, guard and specs have been updated, the repository still names the
 * retired literal in about nine hundred places — generated payloads, historical
 * decision records, retained measurement-only code and coverage — and every one
 * of them must be justified rather than silently left behind. This spec makes
 * the sweep executable:
 *
 * - the report at `docs/balance/instantFaceOff-retirement-sweep.md` is the
 *   single list of every file that still names the literal;
 * - a **new** occurrence in an unlisted file fails here, so no document or
 *   payload can drift back into calling the mechanic current unnoticed;
 * - a listed file that no longer names the literal also fails, so the report
 *   stays a live inventory rather than a stale snapshot; and
 * - the current-facing documents must keep saying the mechanic is **retired**
 *   and never present it as selectable or shipped.
 *
 * The scan mirrors the report's declared command: repo text files only, with
 * the `core/` submodule and generated/build/tool directories excluded.
 *
 * @module tests/the-rising/instantFaceOff-retirement-sweep.test
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const LITERAL = 'instantFaceOff';

const SWEEP_PATH = join(
  REPO_ROOT,
  'docs/balance/instantFaceOff-retirement-sweep.md',
);
const DECISION_PATH = join(
  REPO_ROOT,
  'docs/balance/instantFaceOff-retirement-decision.md',
);

const SWEEP = readFileSync(SWEEP_PATH, 'utf8');
const DECISION = readFileSync(DECISION_PATH, 'utf8');

/** Directories the report's command excludes (the `core/` submodule is its own repo). */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.worklog',
  '.vitest-attachments',
  'core',
  'coverage',
]);

/** Text extensions the scan reads (binary assets can never name the literal meaningfully). */
const TEXT_EXTENSIONS = [
  '.md',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.yml',
  '.yaml',
  '.txt',
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function isTextFile(path: string): boolean {
  return TEXT_EXTENSIONS.some((extension) => path.endsWith(extension));
}

/** Repo-relative, slash-separated paths of every text file that names the literal. */
function filesNamingTheLiteral(): string[] {
  return walk(REPO_ROOT)
    .filter(isTextFile)
    .filter((path) => readFileSync(path, 'utf8').includes(LITERAL))
    .map((path) => relative(REPO_ROOT, path).split(sep).join('/'))
    .sort();
}

/** The first cell of every row in the report's inventory table. */
function listedPaths(): string[] {
  const paths: string[] = [];
  for (const match of SWEEP.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)) {
    const path = match[1]?.trim();
    if (path) {
      paths.push(path);
    }
  }
  return [...new Set(paths)].sort();
}

describe('instantFaceOff retirement sweep (parent AC7)', () => {
  const scanned = filesNamingTheLiteral();
  const listed = listedPaths();

  it('scans a non-trivial share of the repository', () => {
    // Guards the walk itself: a broken exclusion list or a wrong root would
    // silently pass an empty set-equality check.
    expect(scanned.length).toBeGreaterThan(100);
    expect(scanned).toContain('README.md');
    expect(scanned).toContain('src/TheRisingProgression.ts');
  });

  it('lists every file that still names the literal', () => {
    const unlisted = scanned.filter((path) => !listed.includes(path));
    expect(unlisted).toEqual([]);
  });

  it('lists only files that still name the literal', () => {
    const stale = listed.filter((path) => {
      const full = join(REPO_ROOT, path.split('/').join(sep));
      return !existsSync(full) || !readFileSync(full, 'utf8').includes(LITERAL);
    });
    expect(stale).toEqual([]);
  });

  it('documents the method, the classes and the retirement record', () => {
    // The report must be reproducible: the command it quotes is the scan above.
    expect(SWEEP).toContain('grep -rlI');
    expect(SWEEP).toContain('docs/balance/instantFaceOff-retirement-sweep.md');
    // It points at the ruling so a reader can act on a justification.
    expect(SWEEP).toContain('instantFaceOff-retirement-decision.md');
    // Both retained-code rules are stated, not implied.
    expect(SWEEP.toLowerCase()).toContain('measurement-only');
    expect(SWEEP.toLowerCase()).toContain('historical');
  });

  it('keeps the current-facing documents on the retirement, not the mechanic', () => {
    const currentFacing = [
      'README.md',
      'docs/balance/README.md',
      'src/TheRisingHelpContent.ts',
    ];
    const docs = currentFacing.map((path) => ({
      path,
      text: readFileSync(join(REPO_ROOT, path.split('/').join(sep)), 'utf8'),
    }));

    for (const { path, text } of docs) {
      const mentionsLiteral = text.includes(LITERAL);
      // The help copy has been rewritten to describe only the shipped mechanic;
      // the two markdown documents still name the retired one to explain it.
      if (mentionsLiteral) {
        expect(text, `${path} must name the retirement`).toMatch(
          /retir(?:ed|ement)/i,
        );
      }
    }

    // No current-facing document may call the retired value selectable,
    // shipped, current or still open.
    const banned = [
      /instantFaceOff[^\n]{0,40}\bis\s+(?:a\s+)?(?:selectable|shipped|current|available)\b/i,
      /second\s+shipped\s+mechanic,?\s*`?instantFaceOff/i,
      /instantFaceOff[^\n]{0,60}\bstill\s+open\b/i,
    ];
    for (const { path, text } of docs) {
      for (const pattern of banned) {
        expect(text, `${path} must not present the retired mechanic as current`).not.toMatch(
          pattern,
        );
      }
    }
  });

  it('is linked from the retirement decision record', () => {
    expect(DECISION).toContain('instantFaceOff-retirement-sweep.md');
  });
});
