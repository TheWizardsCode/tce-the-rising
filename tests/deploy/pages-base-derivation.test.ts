/**
 * Production Pages build correctness tests
 * (parent RISE-0MXTGS4WS005KNT8).
 *
 * Verifies the observable production-build behaviour that makes the GitHub
 * Pages deployment addressable at its project path:
 *  - the production base is derived generically from `package.json` `name`
 *    (last path segment) — the real build emits `/tce-the-rising/assets/...`;
 *  - a `PAGES_BASE` environment override replaces the derived base;
 *  - the page title is 1916: The Rising-specific;
 *  - the client-side 404 guard resolves its target under the production base.
 *
 * Each build runs against the real `vite.config.ts` into a temp outDir so the
 * repo `dist/` is never touched.
 */
import { afterAll, describe, it, expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { build } from 'vite';

const REPO_ROOT = process.cwd();
const DEFAULT_BASE = '/tce-the-rising/';

/**
 * Each case runs a full production `vite build` in-process. Under host/CI
 * load a single build can take minutes, so the timeout leaves comfortable
 * headroom without allowing a hung build to block the suite.
 */
const BUILD_TEST_TIMEOUT = 600_000;

/** Build the production app into a temp dir, optionally overriding PAGES_BASE. */
async function buildToTemp(pagesBase?: string): Promise<string> {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rise-pages-derive-'));
  const prevGames = process.env.GAMES_CONFIG;
  const prevPages = process.env.PAGES_BASE;
  process.env.GAMES_CONFIG = 'game';
  if (pagesBase === undefined) delete process.env.PAGES_BASE;
  else process.env.PAGES_BASE = pagesBase;
  try {
    await build({
      mode: 'production',
      root: REPO_ROOT,
      configFile: path.join(REPO_ROOT, 'vite.config.ts'),
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true, sourcemap: false },
    });
    return outDir;
  } catch (e) {
    fs.rmSync(outDir, { recursive: true, force: true });
    throw e;
  } finally {
    if (prevGames === undefined) delete process.env.GAMES_CONFIG;
    else process.env.GAMES_CONFIG = prevGames;
    if (prevPages === undefined) delete process.env.PAGES_BASE;
    else process.env.PAGES_BASE = prevPages;
  }
}

/**
 * The default-base build is shared by every case that asserts against the
 * production (derived) base. Two cases previously ran byte-identical builds,
 * which under heavy host load pushed a single test past the deliberate build
 * ceiling (RISE-0MY3W69LV007QTIS); memoising one build cuts this file's
 * production-build count from three to two with no lost assertion.
 *
 * The temp outDir is removed once, after the suite, because the shared build
 * outlives any individual case.
 */
let sharedDefaultBuild: Promise<string> | undefined;
const sharedOutDirs: string[] = [];

function defaultBuild(): Promise<string> {
  if (!sharedDefaultBuild) {
    sharedDefaultBuild = buildToTemp().then((dir) => {
      sharedOutDirs.push(dir);
      return dir;
    });
  }
  return sharedDefaultBuild;
}

afterAll(() => {
  for (const dir of sharedOutDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** Concatenate the emitted JS bundle so we can assert built-in constants. */
function bundledJs(outDir: string): string {
  const assetsDir = path.join(outDir, 'assets');
  return fs
    .readdirSync(assetsDir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf-8'))
    .join('\n');
}

describe('production pages base derivation', () => {
  it('derives /tce-the-rising/ from package.json and gives the page a Rising title', async () => {
    const outDir = await defaultBuild();
    const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf-8');
    // Derived from the package name — the real build emits the Pages base.
    expect(html).toMatch(
      new RegExp(`src="${DEFAULT_BASE}assets/index-[^"]+\\.js"`),
    );
    expect(html).not.toMatch(/src="\/assets\//);
    // Game-specific identity (index.html is scaffold-copied; the title is a
    // reviewed local edit pinned here so a re-scaffold cannot silently lose it).
    expect(html).toMatch(/<title>1916: The Rising — Tableau Card Engine<\/title>/);
  }, BUILD_TEST_TIMEOUT);

  it('honours the PAGES_BASE override for forks and custom domains', async () => {
    const outDir = await buildToTemp('/custom-base/');
    try {
      const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf-8');
      expect(html).toMatch(/src="\/custom-base\/assets\/index-[^"]+\.js"/);
      expect(html).not.toContain(`src="${DEFAULT_BASE}assets/`);
      expect(html).not.toMatch(/src="\/assets\//);
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }, BUILD_TEST_TIMEOUT);

  it('the bundled 404 guard targets the production Pages base', async () => {
    const outDir = await defaultBuild();
    // The inline module guard is bundled; Vite resolves import.meta.env.BASE_URL
    // at build time, so the emitted base must be the Pages path, not '/'.
    const bundle = bundledJs(outDir);
    expect(bundle).toContain('404.html');
    expect(bundle).toContain(DEFAULT_BASE);
  }, BUILD_TEST_TIMEOUT);
});
