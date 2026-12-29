/**
 * 1916: The Rising — full-suite acceptance for the stacked face-off fix
 * (RISE-0MY6736CW0086O90, parent RISE-0MY64VLOY006PHWN AC6).
 *
 * The fix landed as six slices (RISE-0MY6733K60025THV,
 * RISE-0MY67343I006PUSX, RISE-0MY6734P7003EDQV, RISE-0MY673591002LH6H,
 * RISE-0MY6735T2001N7WV). This spec is the acceptance record: it pins that
 * every parent acceptance criterion still traces to a live spec that the
 * project's own vitest projects and suite commands actually collect, that the
 * live documentation still states the widened contested gate with no stale
 * top-card-only claim, and that the reported stacked contest stays an
 * **impossible** one in the *shipped* content — the fixture the regressions
 * pin. A content edit that quietly made the reported stack coexistent would
 * hollow out AC1's proof while every slice still passed, so the fixture's
 * impossibility is asserted here against the shipped figures rather than
 * against a fixture-local copy of their dates.
 *
 * @module tests/the-rising/face-off-fix-acceptance.test
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { adultWindowsOverlap, adultWindow } from '../../src/TheRisingContent';

const REPO_ROOT = new URL('../../', import.meta.url);

function readRepoFile(relativePath: string): string {
  return readFileSync(new URL(relativePath, REPO_ROOT), 'utf8');
}

function repoFileExists(relativePath: string): boolean {
  return existsSync(new URL(relativePath, REPO_ROOT));
}

const PARENT = 'RISE-0MY64VLOY006PHWN';

/**
 * The acceptance evidence for each parent acceptance criterion: the spec that
 * proves it and the work-item id it names, so the proof can never be edited
 * into a spec that quietly stops referencing the fix.
 */
interface AcceptanceEvidence {
  /** The parent acceptance criterion, by number. */
  ac: string;
  /** The slice whose spec carries the proof. */
  slice: string;
  /** Repo-relative spec path. */
  spec: string;
}

const EVIDENCE: readonly AcceptanceEvidence[] = [
  // AC1 — impossible stacks cannot be formed: the rules regression (pinned
  // red by RISE-0MY6733K60025THV) and the shared gate's own spec.
  { ac: 'AC1', slice: 'RISE-0MY6733K60025THV', spec: 'tests/the-rising/TheRisingRules.test.ts' },
  { ac: 'AC1', slice: 'RISE-0MY67343I006PUSX', spec: 'tests/the-rising/TheRisingPlacementGate.test.ts' },
  // AC2 — the resolution gate can never be left held: the controller spec and
  // the browser-scoped follow-up-action regression.
  { ac: 'AC2', slice: 'RISE-0MY6734P7003EDQV', spec: 'tests/the-rising/TheRisingGateRelease.test.ts' },
  { ac: 'AC2', slice: 'RISE-0MY6734P7003EDQV', spec: 'tests/the-rising/the-rising-interaction.browser.test.ts' },
  // AC3 — a voided contest is never silent.
  { ac: 'AC3', slice: 'RISE-0MY673591002LH6H', spec: 'tests/the-rising/TheRisingRules.test.ts' },
  { ac: 'AC3', slice: 'RISE-0MY673591002LH6H', spec: 'tests/the-rising/the-rising-interaction.browser.test.ts' },
  // AC4 — symmetric and AI-consistent: the policy gate and the search probe.
  { ac: 'AC4', slice: 'RISE-0MY67343I006PUSX', spec: 'tests/the-rising/TheRisingAdversary.test.ts' },
  { ac: 'AC4', slice: 'RISE-0MY67343I006PUSX', spec: 'tests/the-rising/TheRisingAdversarySearch.test.ts' },
  // AC5 — documentation and help text.
  { ac: 'AC5', slice: 'RISE-0MY6735T2001N7WV', spec: 'tests/the-rising/contested-gate-docs.test.ts' },
];

/** The repo's own vitest project globs and the suite commands. */
const VITE_CONFIG = readRepoFile('vite.config.ts');
const SUITE_CONFIG = JSON.parse(readRepoFile('.pi/test-config.json')) as {
  suiteCommands?: readonly string[];
  groups?: Record<string, { commands?: readonly string[] }>;
};
const PACKAGE_JSON = JSON.parse(readRepoFile('package.json')) as {
  scripts?: Record<string, string>;
};

const UNIT_INCLUDE = "include: ['tests/**/*.test.ts']";
const BROWSER_INCLUDE = "include: ['tests/**/*.browser.test.ts']";
/** The one browser-scoped spec among the acceptance evidence. */
const BROWSER_SPEC = 'tests/the-rising/the-rising-interaction.browser.test.ts';

/** Every live doc that states the contested gate, by repo-relative path. */
function liveDocsStatingTheContestedGate(): readonly string[] {
  const topdocs = readdirSync(new URL('docs/', REPO_ROOT))
    .filter((name) => name.endsWith('.md'))
    .map((name) => `docs/${name}`);
  const candidates = ['README.md', ...topdocs, 'src/help-content.json'];
  return candidates.filter((relativePath) => {
    try {
      return /opposing stack/i.test(readRepoFile(relativePath));
    } catch {
      return false;
    }
  });
}

const DOCS_SPEC = readRepoFile('tests/the-rising/contested-gate-docs.test.ts');
const GATE_DOC_PATHS = liveDocsStatingTheContestedGate();

describe(`face-off fix acceptance — every acceptance criterion traces to a collected spec (${PARENT} AC6)`, () => {
  it('names a spec for every acceptance criterion, and each spec exists', () => {
    const missing = EVIDENCE.filter((entry) => !repoFileExists(entry.spec));
    expect(
      missing.map((entry) => `${entry.ac}: ${entry.spec}`),
      'every traced spec file is present in the repo',
    ).toEqual([]);
    expect(new Set(EVIDENCE.map((entry) => entry.ac)).size).toBe(5);
  });

  it('names the fix slice in each traced spec, with assertions', () => {
    for (const entry of EVIDENCE) {
      const source = readRepoFile(entry.spec);
      expect(
        source,
        `${entry.spec} must still name ${entry.slice} (${entry.ac})`,
      ).toContain(entry.slice);
      expect(source, `${entry.spec} still asserts something`).toContain('expect(');
    }
  });

  it('collects every unit spec in the unit project and the browser spec in the browser project', () => {
    expect(VITE_CONFIG, 'the unit project collects tests/**/*.test.ts').toContain(UNIT_INCLUDE);
    expect(
      VITE_CONFIG,
      'the browser project collects tests/**/*.browser.test.ts',
    ).toContain(BROWSER_INCLUDE);
    for (const entry of EVIDENCE) {
      expect(
        VITE_CONFIG,
        `${entry.spec} (${entry.ac}) is not excluded from collection`,
      ).not.toContain(entry.spec);
      expect(
        entry.spec.endsWith('.browser.test.ts'),
        `${entry.spec} matches its vitest project's glob`,
      ).toBe(entry.spec === BROWSER_SPEC);
    }
  });

  it('runs both vitest projects through the project suite commands', () => {
    expect(PACKAGE_JSON.scripts?.test, 'npm test runs the unit project').toContain(
      '--project unit',
    );
    const commands = [
      ...(SUITE_CONFIG.suiteCommands ?? []),
      ...Object.values(SUITE_CONFIG.groups ?? {}).flatMap(
        (group) => group.commands ?? [],
      ),
    ];
    expect(
      commands.filter((command) => command.includes('--project browser')).length,
      'the suite command runs the browser project',
    ).toBeGreaterThan(0);
    // The unit project is reached through the npm script, not duplicated here.
    expect(
      commands.filter((command) => /(^|\s)npm(?:\s+--?[\w-]+)*\s+test\b/.test(command)).length,
      'the suite command runs the npm unit script',
    ).toBeGreaterThan(0);
  });
});

describe(`face-off fix acceptance — the live docs state the widened gate (${PARENT} AC5)`, () => {
  it('covers every live doc that states the contested gate', () => {
    expect(
      GATE_DOC_PATHS,
      'the contested gate is still described in live docs',
    ).toContain('docs/card-stacking-design.md');
    const uncovered = GATE_DOC_PATHS.filter((relativePath) => !DOCS_SPEC.includes(relativePath));
    expect(
      uncovered,
      'the docs spec reads every live doc that states the contested gate',
    ).toEqual([]);
  });

  it('keeps a singular opposing figure out of every live doc', () => {
    const stale = GATE_DOC_PATHS.flatMap((relativePath) => {
      const text = readRepoFile(relativePath);
      const hits: string[] = [];
      // Only the singular gate-subject phrasings are stale; "the opposing cards
      // the exchange removed" (VP scoring) and "not only its top card" (the
      // widened rule's own wording) are both legitimate.
      for (const pattern of [
        /\bopposing figure\b/i,
        /\bopposing card\b/i,
        /reads? (only )?the top card/i,
        /the occupant (it|you) could/i,
      ]) {
        if (pattern.test(text)) {
          hits.push(`${relativePath}: ${pattern}`);
        }
      }
      return hits;
    });
    expect(stale, 'no live doc keeps a top-card-only contested gate claim').toEqual([]);
  });
});

describe(`face-off fix acceptance — the reported stacked contest stays impossible in the shipped content (${PARENT} AC1)`, () => {
  // The reported match (parent RISE-0MY64VLOY006PHWN): Máire Rua O'Brien and
  // Eoghan Rua Ó Néill laid against James Ussher **over** Robert Devereux,
  // 2nd Earl of Essex. Both player cards meet the top card (Ussher) and neither
  // meets the buried Devereux, so the contest can never resolve — the reason
  // the gate now reads the whole opposing stack.
  const TOP_CARD = 'james-ussher';
  const BURIED_CARD = 'robert-devereux-essex';
  const PLAY = ['maire-rua-obrien', 'owen-roe-oneill'] as const;

  const windowOf = (figureId: string) => {
    const window = adultWindow(figureId);
    expect(window, `${figureId} is shipped content`).not.toBeNull();
    return window!;
  };

  it('keeps the top card a contemporary of both played cards', () => {
    const top = windowOf(TOP_CARD);
    for (const figureId of PLAY) {
      expect(
        adultWindowsOverlap(top, windowOf(figureId)),
        `${figureId} coexists with the top card — the play looked legal before the fix`,
      ).toBe(true);
    }
  });

  it('keeps the buried card a non-contemporary of both played cards', () => {
    const buried = windowOf(BURIED_CARD);
    for (const figureId of PLAY) {
      expect(
        adultWindowsOverlap(buried, windowOf(figureId)),
        `${figureId} cannot meet the buried member, so the contest can never resolve`,
      ).toBe(false);
    }
  });

  it('keeps the buried card earlier-dying so it sits beneath the top card', () => {
    // The stack shape the regressions build: the stack's top is its
    // latest-dying member, so the earlier-dying buried member is the one a
    // top-only gate never reads. Every played card reaches adulthood only
    // after that buried member's death, so no play can meet it.
    const buried = windowOf(BURIED_CARD);
    const top = windowOf(TOP_CARD);
    expect(buried.to, 'the buried member dies before the top card').toBeLessThan(top.to);
    for (const figureId of PLAY) {
      expect(
        windowOf(figureId).from,
        `${figureId} reaches adulthood only after the buried member's death`,
      ).toBeGreaterThan(buried.to);
    }
  });
});