/**
 * Chunk-parallel seeding for the balance-evidence sweep scripts
 * (RISE-0MY7JYPLR007U5Y6).
 *
 * A seeded sweep is a set of independent, deterministic per-seed matches, so
 * splitting the batch across worker processes and folding the summaries in seed
 * order produces byte-identical measured figures while using the host's cores.
 * The recorded generation command is unchanged; this is a compute-only
 * optimisation so a full re-measurement of the corpus fits in one measurement
 * session.
 *
 * Worker count comes from `RISING_SWEEP_WORKERS` (default: up to 8, leaving
 * headroom for the rest of the host) and is capped by the batch size. Small
 * batches (`< 8` seeds) and `RISING_SWEEP_WORKERS=1` run in-process unchanged.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Seed } from '../src/TheRisingContent';
import {
  runHeadlessMatch,
  summariseSweepSummaries,
  type HeadlessMatchOptions,
  type HeadlessMatchSummary,
  type HeadlessSweepSummary,
} from '../tests/the-rising/risingMatchHarness';

const WORKER_PATH = fileURLToPath(new URL('./rising-sweep-worker.ts', import.meta.url));
const MIN_SEEDS_PER_WORKER = 4;

function resolveWorkerCount(seedCount: number): number {
  const raw = process.env.RISING_SWEEP_WORKERS;
  let requested: number;
  if (raw !== undefined && raw.trim() !== '') {
    const parsed = Number(raw);
    requested = Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
  } else {
    requested = Math.max(1, Math.min(8, availableParallelism() - 2));
  }
  const bySize = Math.max(1, Math.ceil(seedCount / MIN_SEEDS_PER_WORKER));
  return Math.max(1, Math.min(requested, bySize));
}

function splitChunks<T>(items: readonly T[], chunkCount: number): T[][] {
  const chunks: T[][] = [];
  const base = Math.floor(items.length / chunkCount);
  const extra = items.length % chunkCount;
  let offset = 0;
  for (let index = 0; index < chunkCount; index += 1) {
    const size = base + (index < extra ? 1 : 0);
    chunks.push(items.slice(offset, offset + size));
    offset += size;
  }
  return chunks.filter((chunk) => chunk.length > 0);
}

/**
 * Run a per-seed job across worker processes and return the per-seed results in
 * input seed order. `jobWithoutSeeds` selects the worker operation (a plain
 * sweep or one key-moments arm); `localRun` is the identical in-process path
 * used for small batches or when parallelism is switched off.
 */
export function runSeedChunksParallel<T>(
  seeds: readonly Seed[],
  jobWithoutSeeds: Record<string, unknown>,
  localRun: (seeds: readonly Seed[]) => T[],
): T[] {
  const workers = resolveWorkerCount(seeds.length);
  if (workers <= 1 || seeds.length < 8) {
    return localRun(seeds);
  }
  const chunks = splitChunks(seeds, workers);
  const started = Date.now();
  const workDir = mkdtempSync(join(tmpdir(), 'rising-sweep-'));
  const quote = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`;
  try {
    const jobs = chunks.map((chunk, index) => {
      const jobPath = join(workDir, `job-${index}.json`);
      const outPath = join(workDir, `out-${index}.json`);
      const errPath = join(workDir, `err-${index}.log`);
      writeFileSync(jobPath, JSON.stringify({ ...jobWithoutSeeds, seeds: chunk }), 'utf8');
      return { jobPath, outPath, errPath };
    });
    // The sweep scripts are synchronous, so hand the fan-out to the shell:
    // every worker runs in the background and `wait` blocks until all finish.
    const lines = [
      'pids=()',
      ...jobs.map(
        ({ jobPath, outPath, errPath }, index) =>
          `npx --no-install vite-node --script ${quote(WORKER_PATH)} ${quote(jobPath)} ${quote(outPath)} >/dev/null 2>${quote(errPath)} & pids[${index}]=$!`,
      ),
      'status=0',
      ...jobs.map(({ errPath }, index) =>
        `wait "\${pids[${index}]}" || { echo "=== worker ${index} failed ===" >&2; cat ${quote(errPath)} >&2; status=1; }`,
      ),
      'exit "$status"',
    ];
    execFileSync('bash', ['-c', lines.join('\n')], {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'inherit',
    });
    const results: T[] = [];
    for (const { outPath } of jobs) {
      results.push(...(JSON.parse(readFileSync(outPath, 'utf8')) as T[]));
    }
    console.error(
      `[rising-sweep-parallel] ${seeds.length} seeds across ${chunks.length} workers in ${((Date.now() - started) / 1000).toFixed(1)}s`,
    );
    return results;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** Parallel replacement for `runHeadlessSweep` used by the evidence scripts. */
export function runHeadlessSweepParallel(
  seeds: readonly Seed[],
  options: HeadlessMatchOptions = {},
): HeadlessSweepSummary {
  const summaries = runSeedChunksParallel<HeadlessMatchSummary>(
    seeds,
    { kind: 'sweep', options },
    (allSeeds) => allSeeds.map((seed) => runHeadlessMatch(seed, options)),
  );
  return summariseSweepSummaries(summaries, options);
}
