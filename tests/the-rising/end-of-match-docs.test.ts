/**
 * Documentation guards for the shipped end-of-match rules
 * (RISE-0MW7V58ZP0058NMI, AC9) and for the single shipped progression mechanic
 * (RISE-0MWZC2EKZ000XW4R, parent RISE-0MWZ7P7WC006JTFE AC3/AC7).
 *
 * `instantFaceOff` is **retired, not retuned**: the player-facing copy and the
 * balance record may name it only as history, never as a selectable or current
 * mechanic. The retirement's ruling, lever frontier and reversal path live in
 * `docs/balance/instantFaceOff-retirement-decision.md`.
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
 * - the `game-end` transcript event doc names both ends too;
 * - the cadence report narrative names the shipped end rules instead of the
 *   retired last-slot rule;
 * - no live-tree comment claims the retired trigger ended matches;
 * - the instantFaceOff strategic cadence artefact this item re-measured names
 *   the ends it actually measured.
 *
 * Historical decision records and generated sweep artefacts under `docs/` are
 * deliberately out of scope — they are dated measurements of the ruleset that
 * was in force when they were written — EXCEPT an artefact this item
 * re-recorded under the new rules, whose narrative must describe what it
 * measured (RISE-0MWXF3IVC0097BRM).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildRisingHelpSections } from '../../src/TheRisingHelpContent';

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

/** A Markdown section body, from its heading to the next `##`/`###` heading. */
function markdownSection(source: string, heading: string): string {
  const start = source.indexOf(heading);
  if (start < 0) throw new Error(`document must carry the "${heading}" heading`);
  const next = source.indexOf('\n##', start + heading.length);
  return next < 0 ? source.slice(start) : source.slice(start, next);
}

/** The parsed body of one authored in-game help section. */
function helpSectionBody(heading: string): string {
  const section = buildRisingHelpSections().find((candidate) => candidate.heading === heading);
  if (!section) throw new Error(`help content must carry the "${heading}" section`);
  return section.body ?? '';
}

const RETIRED_MECHANIC = 'instantFaceOff';
const SHIPPED_MECHANIC = 'progressiveFaceOff';
const RETIREMENT_RECORD = 'instantFaceOff-retirement-decision.md';
const RETUNE_FRONTIER = 'instantFaceOff-retune-candidates.md';

/**
 * The comment text of a source file — `//` lines, `/* … *\/` blocks and `*`
 * continuation lines, joined. Code is excluded, so a regex literal or a test
 * name that mentions a slot index never trips a comment guard.
 */
function commentText(source: string): string {
  return source
    .split('\n')
    .filter((line) => /^\s*(\/\/|\/\*|\*)/.test(line))
    .join('\n');
}

/**
 * Modules whose comments state the match-end rules. Each must name both end
 * conditions; a comment that words immobility alone reads as the only end.
 */
const END_RULE_MODULES = [
  'src/TheRisingRules.ts',
  'src/TheRisingEvents.ts',
  'src/TheRisingState.ts',
  'src/TheRisingTranscript.ts',
  'src/TheRisingHelpContent.ts',
] as const;

/** Player-facing docs that state the end rules. */
const END_RULE_DOCS = ['README.md', 'docs/end-of-match-dialog.md'] as const;

/**
 * Retired-end claims built from fragments so this guard never flags itself:
 * nothing here may re-state the retired trigger as how a match ends, or claim a
 * single end condition when the shipped rules have two.
 */
const RETIRED_END_CLAIMS: readonly (readonly [string, RegExp])[] = [
  ['rightmost-slot occupancy as the end', new RegExp('last \\\(rightmost\\) slot', 'i')],
  ['termination via the retired rule', new RegExp('terminates via the last' + '-slot rule', 'i')],
  ['a side holding the final slot', new RegExp('(?:occupies|occupied|holds|held) the last' + ' slot', 'i')],
];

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

  it('never claims the retired trigger ended a match in a live comment', () => {
    const offenders = LIVE_TREES.flatMap((tree) => walk(join(REPO_ROOT, tree))).flatMap((path) => {
      const comments = commentText(readFileSync(path, 'utf8'));
      const relative = path.slice(REPO_ROOT.length);

      return RETIRED_END_CLAIMS.filter(([, pattern]) => pattern.test(comments)).map(
        ([claim]) => `${relative} — ${claim}`,
      );
    });

    expect(offenders).toEqual([]);
  });

  it('documents the game-end transcript event as both ends', () => {
    const lines = read('src/TheRisingTranscript.ts').split('\n');
    const eventIndex = lines.findIndex((line) =>
      line.includes('export interface RisingGameEndEvent'),
    );

    expect(eventIndex).toBeGreaterThan(0);
    // Collect the whole JSDoc block above the interface, not just its last line.
    const docLines: string[] = [];
    for (let index = eventIndex - 1; index >= 0; index -= 1) {
      const line = lines[index]!.trim();
      const isDocLine = line.startsWith('/**') || line.startsWith('*');
      if (!isDocLine) break;
      docLines.unshift(line);
      if (line.startsWith('/**')) break;
    }

    const eventDoc = docLines.join('\n');
    // Immobility: no legal action at all.
    expect(eventDoc).toMatch(/no legal action|immobil/i);
    // The second end: a completed whole-timeline wall.
    expect(eventDoc).toMatch(/wall/i);
  });

  it('names both ends in every module that documents the end rules', () => {
    const offenders = END_RULE_MODULES.flatMap((path) => {
      const comments = commentText(read(path));
      const namesImmobility = /no legal action|immobil/i.test(comments);
      const namesWall = /wall/i.test(comments);

      return namesImmobility && namesWall
        ? []
        : [`${path} (immobility=${namesImmobility}, wall=${namesWall})`];
    });

    expect(offenders).toEqual([]);
  });

  it('never claims a single end condition in the player-facing docs', () => {
    const singleEndClaims: readonly (readonly [string, RegExp])[] = [
      ['a lone immobility end', new RegExp('the single immobility end', 'i')],
      ['one shared end condition', new RegExp('the single shared end condition', 'i')],
    ];
    const offenders = END_RULE_DOCS.flatMap((path) => {
      const source = read(path);

      return singleEndClaims
        .filter(([, pattern]) => pattern.test(source))
        .map(([claim]) => `${path} — ${claim}`);
    });

    expect(offenders).toEqual([]);
  });

  it('describes the re-measured instantFaceOff cadence artefact with the shipped ends', () => {
    const source = read(
      'docs/balance/rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.md',
    );

    expect(source).not.toMatch(/terminates via the last-slot rule/i);
    expect(source).toMatch(/terminates on[^\n]*(wall|deck exhaustion)/i);
  });
});

describe('single shipped progression mechanic documentation guards (AC3/AC7)', () => {
  it('lists only the shipped mechanic as a selectable build value in the README', () => {
    const row = read('README.md')
      .split('\n')
      .find((line) => line.startsWith('| `VITE_RISING_PROGRESSION_MECHANIC`'));

    expect(row, 'README build-variable table row for the progression mechanic').toBeDefined();
    expect(row).toContain(`\`${SHIPPED_MECHANIC}\``);
    expect(row).not.toContain(`\`${RETIRED_MECHANIC}\``);
  });

  it('describes the shipped loop as one mechanic in the README core loop', () => {
    const section = markdownSection(read('README.md'), '### Core loop');

    expect(section).not.toMatch(/two progression mechanics ship/i);
    expect(section).toContain(`\`${SHIPPED_MECHANIC}\``);
  });

  it('marks the retired mechanic as retired in the README progression section', () => {
    const section = markdownSection(read('README.md'), '### Progression mechanics');

    expect(section).not.toMatch(/two mechanics|second shipped mechanic/i);
    expect(section).toContain(`\`${RETIRED_MECHANIC}\`** is retired`);
    expect(section).toContain(RETIREMENT_RECORD);
  });

  it('presents only the shipped mechanic in the in-game Progression Mechanics help', () => {
    const body = helpSectionBody('Progression Mechanics');

    expect(body).not.toContain(`\`${RETIRED_MECHANIC}\``);
    expect(body).not.toMatch(/two progression mechanics/i);
    expect(body).toContain(`\`${SHIPPED_MECHANIC}\``);
  });

  it('documents no retired disposal rule in the in-game face-off help', () => {
    const body = helpSectionBody('Face-off Damage Exchange');

    expect(body).not.toContain(RETIRED_MECHANIC);
  });

  it('does not call the retired mechanic a shipped mechanic in the help module comments', () => {
    const comments = commentText(read('src/TheRisingHelpContent.ts'));

    expect(comments).not.toMatch(/second shipped mechanic/i);
    expect(comments).not.toMatch(/documents both build-time mechanics/i);
    expect(comments).toMatch(/retired/i);
  });

  it('records the breach as resolved by retirement in the balance record', () => {
    const source = read('docs/balance/README.md');

    expect(source).toContain(RETIREMENT_RECORD);
    expect(source).toContain(RETUNE_FRONTIER);
    expect(source).toMatch(/retired[\s\S]{0,40}not retuned/i);
    expect(source).toMatch(/resolved by\s+retirement/i);
    // Today's shipped reading, corrected to the accepted-envelope figures.
    expect(source).toMatch(/0\.524/);
    expect(source).toMatch(/1\.40/);
  });

  it('never presents the retired mechanic as a second shipped mechanic', () => {
    const offenders = ['README.md', 'docs/balance/README.md'].filter((path) =>
      /second shipped mechanic,? `?instantFaceOff/i.test(read(path)),
    );

    expect(offenders).toEqual([]);
  });
});
