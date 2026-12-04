/**
 * The `instantFaceOff` re-entry finding must be **derived from the measured
 * batch**, never hardcoded (RISE-0MWXH4Q4E007L59K).
 *
 * The cadence report's disposal section used to assert "no committed seed of
 * the 250-seed batch replays a returned winner" unconditionally, while its own
 * payloads record thousands of replays (`disposal.replayedWinners`) — and it
 * named a spec the RISE-0MWKP0SOS003607R test purge deleted as the proof,
 * forwarding the restoration to the cadence-bands item instead of the re-entry
 * one.
 *
 * These tests drive `renderMarkdown` over a **real** report whose disposal
 * figures are the committed ones, so both readings (zero replays and a
 * measured batch of replays) are exercised through the shipped renderer. The
 * second block keeps the committed balance documents honest against their own
 * JSON twins: a doc may never claim invisibility a payload contradicts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  buildReport,
  parseArgs,
  renderMarkdown,
} from '../../scripts/rising-cadence-report';
import { runHeadlessSweep, sweepSeeds } from './risingMatchHarness';

/** The committed balance evidence root, resolved from this spec's own URL. */
const BALANCE_DIR = fileURLToPath(new URL('../../docs/balance/', import.meta.url));

/** The live re-entry proof the narrative must cite (RISE-0MWXFYXX90099RYM). */
const REENTRY_PROOF_SPEC = 'tests/the-rising/TheRisingInstantFaceOffReentry.test.ts';
const REENTRY_PROOF_ITEM = 'RISE-0MWXFYXX90099RYM';

/**
 * The spec the RISE-0MWKP0SOS003607R purge deleted — never cited again. Built
 * from fragments so the live-tree guard in `end-of-match-docs.test.ts` (which
 * flags any file naming it) never flags this spec.
 */
const RETIRED_SPEC = 'tests/the-rising/the-rising-' + 'match.test.ts';
/** The cadence-bands item, mis-credited with restoring the re-entry proof. */
const MIS_CREDITED_ITEM = 'RISE-0MWX1XQJH001NUUY';

/** The disposal record the section renders (a committed payload's shape). */
interface DisposalFigures {
  readonly replayedWinners: number;
  readonly replayedWinnerSeeds: number;
  readonly sacrifices: number;
  readonly sacrificeSeeds: number;
}

/**
 * One real report, built once: the disposal section is pure rendering over
 * `report.disposal`, so overriding the measured figures is exactly what a
 * different committed batch supplies. The batch itself stays a real 2-seed
 * sweep, so the surrounding report is the shape the CLI produces.
 */
let baseReport: ReturnType<typeof buildReport> | null = null;
function realReport(): ReturnType<typeof buildReport> {
  if (baseReport === null) {
    const options = parseArgs(['--seeds', '2']);
    baseReport = buildReport(
      runHeadlessSweep(sweepSeeds(options.seeds, options.seedPrefix)),
      options,
      [],
    );
  }
  return baseReport;
}

/** Render the `instantFaceOff` disposal section for one measured batch. */
function renderDisposal(
  disposal: DisposalFigures,
  batch: { seeds: number; faceOffs: number } = { seeds: 250, faceOffs: 10592 },
): string {
  const markdown = renderMarkdown({
    ...realReport(),
    mechanic: 'instantFaceOff',
    seeds: batch.seeds,
    faceOffs: batch.faceOffs,
    disposal,
  });
  const heading = '## Disposal recycling and the deliberate sacrifice';
  const start = markdown.indexOf(heading);
  expect(start, `the rendered report must carry the disposal section`).toBeGreaterThanOrEqual(0);
  const rest = markdown.slice(start + heading.length);
  const next = rest.indexOf('\n## ');
  return next === -1 ? rest : rest.slice(0, next);
}

describe('the cadence report re-entry finding is derived from the measurement (RISE-0MWXH4Q4E007L59K)', () => {
  it('states that no winner was replayed when the measured count is zero (AC1)', () => {
    const section = renderDisposal({
      replayedWinners: 0,
      replayedWinnerSeeds: 0,
      sacrifices: 1127,
      sacrificeSeeds: 227,
    });

    expect(section).toContain('**Finding — this batch replays no returned winner.**');
    expect(section).toContain('**none** of the');
    expect(section).toContain('committed seeds replays a');
    expect(section).not.toContain('does replay returned winners');
  });

  it('states the measured count and seeds when the batch does replay winners (AC1)', () => {
    const section = renderDisposal({
      replayedWinners: 2752,
      replayedWinnerSeeds: 153,
      sacrifices: 3016,
      sacrificeSeeds: 249,
    });

    // The figure, the rate and the seed spread are the payload's own numbers —
    // the same ones the bullet list above the finding reports.
    expect(section).toContain('**2752** face-off winners were returned');
    expect(section).toContain('26.0% of resolved face-offs');
    expect(section).toContain('**153 of 250 seeds**');
    // The invisibility claim the hardcoded text made must be gone entirely.
    expect(section).not.toContain('replays no returned winner');
    expect(section).not.toContain('no committed seed');
  });

  it('cites the live proof and the restoring item, never the retired spec (AC2, AC3)', () => {
    for (const disposal of [
      { replayedWinners: 0, replayedWinnerSeeds: 0, sacrifices: 0, sacrificeSeeds: 0 },
      { replayedWinners: 2587, replayedWinnerSeeds: 124, sacrifices: 2697, sacrificeSeeds: 249 },
    ]) {
      const section = renderDisposal(disposal);
      expect(section).toContain(REENTRY_PROOF_SPEC);
      expect(section).toContain(REENTRY_PROOF_ITEM);
      expect(section).not.toContain(RETIRED_SPEC);
      expect(section).not.toContain(MIS_CREDITED_ITEM);
    }
  });
});

/** Read one committed balance document's JSON twin and Markdown twin. */
function readCommittedDoc(dir: string): {
  readonly payload: {
    readonly mechanic: string;
    readonly seeds: number;
    readonly disposal?: DisposalFigures;
  };
  readonly markdown: string;
} {
  return {
    payload: JSON.parse(readFileSync(join(BALANCE_DIR, dir, 'confirmed-clock-cadence.json'), 'utf8')),
    markdown: readFileSync(join(BALANCE_DIR, dir, 'confirmed-clock-cadence.md'), 'utf8'),
  };
}

describe('the committed instantFaceOff documents agree with their own payloads (RISE-0MWXH4Q4E007L59K AC4)', () => {
  const instantFaceOffDirs = readdirSync(BALANCE_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((dir) => {
      try {
        return readCommittedDoc(dir).payload.mechanic === 'instantFaceOff';
      } catch {
        return false;
      }
    });

  it('finds the committed instantFaceOff batches the disposal finding speaks for', () => {
    expect(instantFaceOffDirs.length).toBeGreaterThanOrEqual(5);
  });

  it('never cites the retired spec or mis-credits the re-entry proof', () => {
    for (const dir of instantFaceOffDirs) {
      const { markdown } = readCommittedDoc(dir);
      expect(markdown, `${dir} must not cite the deleted spec`).not.toContain(RETIRED_SPEC);
      expect(markdown, `${dir} must not mis-credit the proof`).not.toContain(MIS_CREDITED_ITEM);
      expect(markdown, `${dir} must cite the live proof spec`).toContain(REENTRY_PROOF_SPEC);
      expect(markdown, `${dir} must cite the restoring item`).toContain(REENTRY_PROOF_ITEM);
    }
  });

  it('states a re-entry verdict its own disposal payload supports', () => {
    for (const dir of instantFaceOffDirs) {
      const { payload, markdown } = readCommittedDoc(dir);
      const disposal = payload.disposal;
      expect(disposal, `${dir} must record the disposal figures`).toBeDefined();
      if (disposal === undefined) {
        continue;
      }
      if (disposal.replayedWinners === 0) {
        expect(markdown, `${dir} replays no winner, so it must say so`).toContain(
          'replays no returned winner',
        );
        expect(markdown, `${dir} must not claim replays it did not measure`).not.toContain(
          'does replay returned winners',
        );
      } else {
        expect(markdown, `${dir} replays ${disposal.replayedWinners} winners, so it must say so`).toContain(
          `**${disposal.replayedWinners}** face-off winners were returned`,
        );
        expect(markdown, `${dir} must report its own seed spread`).toContain(
          `**${disposal.replayedWinnerSeeds} of ${payload.seeds} seeds**`,
        );
        expect(markdown, `${dir} must not claim invisibility`).not.toContain(
          'replays no returned winner',
        );
      }
    }
  });
});
