# Balance evidence

Measurement reports for **1916: The Rising**. Every document here is
*evidence*: it records seeded, reproducible figures from the headless match
harness (`tests/the-rising/risingMatchHarness.ts`) via
`scripts/rising-cadence-report.ts`. No document here changes a rule — a retune
decision is a separate, linked work item.

Reproduce any sweep:

```bash
npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --write docs/balance/rising-sweep-1000
npx vite-node scripts/rising-cadence-report.ts --seeds 250 --write docs/balance/rising-sweep-250
npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --json
```

## Clock cadence and the confirmed loop

- [`confirmed-clock-cadence-decision.md`](./confirmed-clock-cadence-decision.md) —
  the accepted decision: per-board clock step cap + `1916` clamp, with the
  pre-retune baseline it replaced.
- [`confirmed-clock-cadence.md`](./confirmed-clock-cadence.md) /
  [`confirmed-clock-cadence.json`](./confirmed-clock-cadence.json) — the
  headline cadence report at the decision's base commit.

## Dead ends

- [`dead-end-baseline.md`](./dead-end-baseline.md) — the pre-change baseline
  (RISE-0MVLJDRFV009EQO7): how often a side had no legal action at all, with the
  taxonomy and the named masked-stall seeds.
- [`dead-end-elimination.md`](./dead-end-elimination.md) — the closing
  verification (RISE-0MVLJDZ3H008G5VY): **zero** masked stalls after the
  discard replaced the pass, with the before/after balance comparison and the
  drift verdict.

## Raw sweep reports

- [`rising-sweep-250/`](./rising-sweep-250/confirmed-clock-cadence.md) — the
  retained 250-seed committed sweep (the batch the unit suite runs).
- [`rising-sweep-1000/`](./rising-sweep-1000/confirmed-clock-cadence.md) — the
  1,000-seed sweep required by the dead-end elimination acceptance criteria.

Both directories hold a generated Markdown report and its machine-readable
JSON twin (`confirmed-clock-cadence.md` / `.json`).
