/**
 * Committed final-tree cadence evidence (RISE-0MVS6H2E90073C0J, F2 of
 * RISE-0MVRN4V5H0015D7M).
 *
 * The balance review's evidence is the pair of generated reports under
 * `docs/balance/rising-sweep-250-*-final-tree/`. This file pins the properties
 * the parent's AC1/AC5 require of that evidence so a hand-edit or a stale
 * regeneration fails here rather than in the decision record:
 *
 * - both `.md` and `.json` twins are committed for each in-scope mechanic;
 * - each report names a **clean** base commit (no `-dirty`) — a worktree
 *   prototype is evidence, not a baseline;
 * - the report measured the mechanic its directory names, on the committed
 *   `rising-sweep-0` … `rising-sweep-249` batch;
 * - the escape hatches are clean: zero `stuck`, zero `masked-stall` and zero
 *   illegal transitions (parent AC5).
 *
 * The reports are generated artefacts — never edited by hand — so these
 * assertions read the committed JSON, the machine-readable source of truth.
 * The `.md` twin is checked only for the same clean base commit, because it is
 * rendered from the same payload.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { ProgressionMechanic } from '../../src/TheRisingProgression';

interface CommittedCadenceReport {
  readonly baseCommit: string;
  readonly mechanic: ProgressionMechanic;
  readonly seeds: number;
  readonly seedPrefix: string;
  readonly cadence: {
    readonly matches: number;
    readonly endReasons: Record<string, number>;
  };
  readonly deadEnds: {
    readonly maskedStallMatches: number;
    readonly maskedStallTurns: number;
    readonly illegalTransitionSeeds: readonly string[];
  };
}

interface EvidenceCase {
  readonly mechanic: ProgressionMechanic;
  readonly dir: string;
}

const EVIDENCE: readonly EvidenceCase[] = [
  {
    mechanic: 'progressiveFaceOff',
    dir: 'rising-sweep-250-progressiveFaceOff-final-tree',
  },
  {
    mechanic: 'instantFaceOff',
    dir: 'rising-sweep-250-instantFaceOff-final-tree',
  },
];

const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));

function readEvidence(relative: string): string {
  return readFileSync(`${BALANCE_DIR}${relative}`, 'utf8');
}

function readReport(dir: string): CommittedCadenceReport {
  return JSON.parse(
    readEvidence(`${dir}/confirmed-clock-cadence.json`),
  ) as CommittedCadenceReport;
}

describe('committed final-tree cadence evidence (F2)', () => {
  for (const { mechanic, dir } of EVIDENCE) {
    describe(`${mechanic} (${dir})`, () => {
      it('commits both the .md and .json twins', () => {
        expect(readEvidence(`${dir}/confirmed-clock-cadence.json`).length).toBeGreaterThan(0);
        expect(readEvidence(`${dir}/confirmed-clock-cadence.md`).length).toBeGreaterThan(0);
      });

      it('names a clean base commit in both twins', () => {
        const report = readReport(dir);
        expect(report.baseCommit).not.toMatch(/-dirty$/);
        // The rendered Markdown must cite the same clean base commit.
        const markdown = readEvidence(`${dir}/confirmed-clock-cadence.md`);
        expect(markdown).toContain(`from base commit \`${report.baseCommit}\``);
        expect(markdown).not.toMatch(/from base commit `[0-9a-f]+-dirty`/);
      });

      it('measured the mechanic the directory names on the committed batch', () => {
        const report = readReport(dir);
        expect(report.mechanic).toBe(mechanic);
        expect(report.seeds).toBe(250);
        expect(report.seedPrefix).toBe('rising-sweep');
        expect(report.cadence.matches).toBe(250);
      });

      it('reports zero stuck, masked-stall and illegal transitions', () => {
        const report = readReport(dir);
        expect(report.cadence.endReasons.stuck).toBe(0);
        expect(report.cadence.endReasons['masked-stall']).toBe(0);
        expect(report.cadence.endReasons['turn-cap']).toBe(0);
        expect(report.deadEnds.maskedStallMatches).toBe(0);
        expect(report.deadEnds.maskedStallTurns).toBe(0);
        expect(report.deadEnds.illegalTransitionSeeds).toEqual([]);
      });
    });
  }
});
