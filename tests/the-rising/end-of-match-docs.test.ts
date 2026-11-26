/**
 * Documentation guards for the shipped end-of-match rules
 * (RISE-0MW7V58ZP0058NMI, AC9).
 *
 * AC9 requires every related code comment and doc to describe the two shipped
 * ends — a side that can make no legal action (immobility) and a completed
 * whole-timeline wall (timeline control, `VITE_RISING_TIMELINE_VICTORY` on) —
 * and never the retired last-slot trigger. The parent audit caught three live
 * references still describing the retired rule, so this suite pins the
 * corrected wording:
 *
 * - no live source, script or test comment points at a test file that no longer
 *   exists (the retired 250-seed sweep spec was removed by
 *   RISE-0MWKP0SOS003607R);
 * - the `game-over` phase doc names both ends, not immobility alone;
 * - the cadence report narrative names the shipped end rules instead of the
 *   retired last-slot rule.
 *
 * Historical decision records and generated sweep artefacts under `docs/` are
 * deliberately out of scope: they are dated measurements of the ruleset that
 * was in force when they were written.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * The test module the RISE-0MWKP0SOS003607R purge removed. Built from two
 * fragments so this guard never flags itself.
 */
const RETIRED_TEST_MODULE = 'the-rising-match' + '.test';

/** Live (non-doc) trees whose comments describe the shipped rules. */
const LIVE_TREES = ['src', 'scripts', 'tests'] as const;
const LIVE_EXTENSIONS = ['.ts', '.tsx', '.json'] as const;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return entry === 'node_modules' || entry.startsWith('.') ? [] : walk(path);
    }
    return LIVE_EXTENSIONS.some((extension) => entry.endsWith(extension)) ? [path] : [];
  });
}

function read(relativePath: string): string {
  return readFileSync(join(REPO_ROOT, relativePath), 'utf8');
}

describe('end-of-match documentation guards (AC9)', () => {
  it('never points a live source, script or test comment at the retired test module', () => {
    const offenders = LIVE_TREES.flatMap((tree) => walk(join(REPO_ROOT, tree)))
      .filter((path) => readFileSync(path, 'utf8').includes(RETIRED_TEST_MODULE))
      .map((path) => path.slice(REPO_ROOT.length));

    expect(offenders).toEqual([]);
  });

  it('documents the game-over phase as both ends, not immobility alone', () => {
    const source = read('src/TheRisingState.ts');
    const phaseDoc = source
      .split('\n')
      .find((line) => line.includes("'game-over';"));

    expect(phaseDoc).toBeDefined();
    // Immobility: no legal action at all (no place, draw or discard).
    expect(phaseDoc).toMatch(/no legal action/i);
    // The second end: a completed whole-timeline wall.
    expect(phaseDoc).toMatch(/wall/i);
  });

  it('names the shipped end rules in the cadence report narrative', () => {
    const source = read('scripts/rising-cadence-report.ts');

    expect(source).not.toMatch(/every match terminates via the last-slot rule/i);
    expect(source).toMatch(/every match terminates on/i);
    expect(source).toMatch(/wall/i);
    expect(source).toMatch(/deck exhaustion|immobility/i);
  });
});
