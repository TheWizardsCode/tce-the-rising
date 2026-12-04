/**
 * Fast vitest project config shape (RISE-0MX1XYZ2W0095J91).
 *
 * The `fast` vitest project is the feedback profile an implementing agent
 * pays between edits: `vitest run --project fast` (package.json `test:dev`),
 * it excludes the measured heavy 250-seed evidence/sweep files so a ~8-minute
 * unit suite becomes a ~25-second loop.
 *
 * This spec pins the contract as a **config-shape assertion, no vitest
 * execution**: `vite.config.ts` is read as text, the `fast` project's `test`
 * block is located, and its include/exclude/timeout are asserted against the
 * measured evidence committed by the measurement child
 * (`docs/dev/unit-test-timings.md` and its machine-readable twin
 * `docs/dev/unit-test-timings.json`). The full unit suite — the dev-push gate
 * — is deliberately not touched by the `fast` project's exclude list.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
const CONFIG_TEXT = fs.readFileSync(
  path.join(REPO_ROOT, 'vite.config.ts'),
  'utf8',
);
const PACKAGE_JSON = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'),
) as { scripts: Record<string, string> };

/**
 * Machine-readable twin of the measurement doc
 * (RISE-0MX1XWSN8006SR3A): paths are relative to `tests/`.
 */
const TIMINGS = JSON.parse(
  fs.readFileSync(
    path.join(REPO_ROOT, 'docs', 'dev', 'unit-test-timings.json'),
    'utf8',
  ),
) as { excludeList: string[] };

/** Measured heavy files, re-rooted to the project root (vite exclude form). */
const EXPECTED_EXCLUDES = [...TIMINGS.excludeList]
  .map((entry) => `tests/${entry}`)
  .sort();

/**
 * The `fast` project region in the config text: from the first contiguous
 * `//` comment line above the project object (the measurement/scaffold-drift
 * documentation) through the project object's closing brace. Throws (fails
 * the surrounding expectation) when no such project exists.
 */
function fastProjectRegion(text: string): string {
  const marker = "name: 'fast'";
  const nameIdx = text.indexOf(marker);
  if (nameIdx < 0) {
    throw new Error("vite.config.ts must declare a project named 'fast'");
  }
  const lines = text.split('\n');
  const nameLine = lines.findIndex((line) => line.includes(marker));
  let openLine = -1;
  for (let i = nameLine; i >= 0; i -= 1) {
    if (lines[i].trim() === '{') {
      openLine = i;
      break;
    }
  }
  if (openLine < 0) {
    throw new Error("'fast' project object has no opening brace");
  }
  let commentStart = openLine;
  for (let i = openLine - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('//') || trimmed === '') {
      commentStart = i;
    } else {
      break;
    }
  }
  const startChar =
    lines.slice(0, commentStart).join('\n').length + (commentStart > 0 ? 1 : 0);
  let depth = 0;
  for (let i = startChar; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(startChar, i + 1);
    }
  }
  throw new Error("'fast' project object never closes");
}

/** Quoted strings inside the fast project's `exclude: [...]` array. */
function quotedEntries(block: string): string[] {
  const exclude = block.match(/exclude:\s*\[([\s\S]*?)\]/);
  if (!exclude) return [];
  return [...exclude[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

const FAST_BLOCK = fastProjectRegion(CONFIG_TEXT);

describe('fast vitest project (RISE-0MX1XYZ2W0095J91)', () => {
  it('points test:dev at the real fast vitest project, not a missing script (A3)', () => {
    expect(PACKAGE_JSON.scripts['test:dev']).toBe('vitest run --project fast');
  });

  it('includes the unit test files and excludes the browser project (A1)', () => {
    expect(FAST_BLOCK).toContain("include: ['tests/**/*.test.ts']");
    expect(quotedEntries(FAST_BLOCK)).toContain('tests/**/*.browser.test.ts');
  });

  it('excludes exactly the measured heavy evidence/sweep files (A1, B2)', () => {
    const excludes = quotedEntries(FAST_BLOCK).sort();
    expect(excludes).toEqual(['tests/**/*.browser.test.ts', ...EXPECTED_EXCLUDES]);
  });

  it('carries the measurement comment: ranked durations, doc pointer, new 250-seed note (A2)', () => {
    expect(FAST_BLOCK).toMatch(/docs\/dev\/unit-test-timings\.md/);
    expect(FAST_BLOCK).toMatch(/measured/);
    expect(FAST_BLOCK).toMatch(/250-seed/);
  });

  it('keeps a testTimeout below the unit 2_400_000 ceiling (A5)', () => {
    const timeout = FAST_BLOCK.match(/testTimeout:\s*(\d+)/);
    expect(timeout, 'fast project must set an explicit testTimeout').not.toBeNull();
    const seconds = Number(timeout![1]);
    expect(Number.isSafeInteger(seconds)).toBe(true);
    expect(seconds).toBeGreaterThanOrEqual(60_000);
    expect(seconds).toBeLessThan(2_400_000);
  });

  it('documented as accepted scaffold drift (A6)', () => {
    expect(FAST_BLOCK).toMatch(/game-repo-scaffold/);
    expect(FAST_BLOCK).toMatch(/drift|local edit|skip-local/i);
  });
});
