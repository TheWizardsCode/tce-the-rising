/**
 * Transcript-persistence plugin registration (RISE-0MY7KI8FX0092DF5).
 *
 * `POST /api/transcripts` is served by middleware installed by
 * `transcriptPersistPlugin()` from `core/scripts/vite-transcript-plugin.ts`.
 * Without that registration the dev server 404s on every transcript save, the
 * browser console fills with `Failed to load resource: … 404 (Not Found)` and
 * play sessions are never written to `data/transcripts/` — even though the
 * plugin exists and works (core covers it in
 * `core/tests/vite-transcript-plugin-regression.test.ts`).
 *
 * `vite.config.ts` is a skip-local file (see the RISE-0MX1XYZ2W0095J91 comment
 * inside it), so the registration is a hand-maintained edit that a refactor or
 * a partial re-sync can silently drop. This spec therefore pins the contract
 * as a **config-shape assertion, no vitest execution**: the config is read as
 * text and the import, the `command` parameter and the dev-serve-only guard are
 * asserted against the shape `core/vite.config.ts` and the scaffold template
 * (`core/scripts/game-repo-scaffold.ts` renderViteConfig) already emit.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../..');
const CONFIG_TEXT = fs.readFileSync(
  path.join(REPO_ROOT, 'vite.config.ts'),
  'utf8',
);

/** The guard core/vite.config.ts and the scaffold template both emit. */
const DEV_SERVE_GUARD = "command === 'serve' && !process.env.VITEST";

/**
 * The `plugins: [...]` array region of the config text, located by brace
 * counting from `plugins: [`. Throws (failing the surrounding expectation)
 * when the config has no plugin array.
 */
function pluginsRegion(text: string): string {
  const start = text.indexOf('plugins: [');
  if (start < 0) {
    throw new Error('vite.config.ts must declare a `plugins` array');
  }
  let depth = 0;
  for (let i = start + 'plugins'.length; i < text.length; i += 1) {
    if (text[i] === '[') depth += 1;
    else if (text[i] === ']') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  throw new Error('vite.config.ts `plugins` array is not closed');
}

describe('vite.config.ts transcript persistence registration', () => {
  it('imports transcriptPersistPlugin from the core transcript plugin', () => {
    expect(CONFIG_TEXT).toMatch(
      /import\s*\{[^}]*\btranscriptPersistPlugin\b[^}]*\}\s*from\s*'\.\/core\/scripts\/vite-transcript-plugin'/,
    );
  });

  it('receives `command` from the defineConfig callback', () => {
    // The guard is meaningless without the parameter: `defineConfig(({ mode })`
    // alone would leave `command` unresolved at runtime.
    expect(CONFIG_TEXT).toMatch(
      /defineConfig\(\(\{\s*command\s*,\s*mode\s*\}\)\s*=>/,
    );
  });

  it('registers the plugin for dev-serve only, inside the plugins array', () => {
    const plugins = pluginsRegion(CONFIG_TEXT);
    expect(plugins).toContain('transcriptPersistPlugin()');
    expect(plugins).toContain(DEV_SERVE_GUARD);
    // The spread form is the core/scaffold shape: no plugin object at all when
    // the guard is false (builds and Vitest register nothing).
    expect(plugins).toMatch(
      new RegExp(
        `\\.\\.\\.\\(\\s*${DEV_SERVE_GUARD.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` +
          String.raw`\s*\?\s*\[\s*transcriptPersistPlugin\(\)\s*\]\s*:\s*\[\]\s*\)`,
      ),
    );
  });

  it('registers the plugin exactly once (no second unguarded copy)', () => {
    // A second registration outside the guard would re-introduce disk writes
    // during Vitest runs and production builds.
    const registrations = CONFIG_TEXT.match(/transcriptPersistPlugin\(\)/g) ?? [];
    expect(registrations).toHaveLength(1);
  });
});