/**
 * Worker entry for the parallel balance-evidence sweeps
 * (RISE-0MY7JYPLR007U5Y6).
 *
 * Reads one chunk job (a list of seeds plus the sweep options) and writes the
 * per-match {@link HeadlessMatchSummary} JSON array for that chunk. The parent
 * driver (`scripts/rising-sweep-parallel.ts`) spawns one worker per chunk and
 * folds the returned summaries in seed order with the same
 * `summariseSweepSummaries` fold the in-process sweep uses, so the payload is
 * identical to a single-process run. Each match is seeded and pure, so chunk
 * boundaries have no effect on the measured figures.
 */
import { readFileSync, writeFileSync } from 'node:fs';

import type { Seed } from '../src/TheRisingContent';
import {
  runHeadlessMatch,
  type HeadlessMatchOptions,
  type HeadlessMatchSummary,
} from '../tests/the-rising/risingMatchHarness';
import { runBaselineArm, runMomentsArm } from './rising-moments-sweep';

type SweepJob = {
  readonly kind: 'sweep';
  readonly seeds: readonly Seed[];
  readonly options: HeadlessMatchOptions;
};

type MomentsJob = {
  readonly kind: 'moments';
  readonly arm: 'baseline' | 'moments';
  readonly seeds: readonly Seed[];
  readonly options: Parameters<typeof runBaselineArm>[1];
};

type WorkerJob = SweepJob | MomentsJob;

const jobPath = process.argv[2];
const outPath = process.argv[3];
if (jobPath === undefined || outPath === undefined) {
  throw new Error('rising-sweep-worker expects <job.json> <out.json>');
}

const job = JSON.parse(readFileSync(jobPath, 'utf8')) as WorkerJob;
let summaries: HeadlessMatchSummary[];
if (job.kind === 'sweep') {
  summaries = job.seeds.map((seed) => runHeadlessMatch(seed, job.options));
} else {
  summaries = job.seeds.map((seed) =>
    job.arm === 'baseline' ? runBaselineArm(seed, job.options) : runMomentsArm(seed, job.options),
  );
}
writeFileSync(outPath, JSON.stringify(summaries), 'utf8');
