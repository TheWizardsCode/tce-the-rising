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

Each sweep is one progression mechanic. Pass `--mechanic` to pin it
(otherwise the build-resolved mechanic is measured):

```bash
npx vite-node scripts/rising-cadence-report.ts --seeds 250 --mechanic latestDeath --write docs/balance/rising-sweep-250-latestDeath
npx vite-node scripts/rising-cadence-report.ts --seeds 250 --mechanic progressiveFaceOff --write docs/balance/rising-sweep-250-progressiveFaceOff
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
  1,000-seed sweep required by the dead-end elimination acceptance criteria,
  regenerated on the shared-timeline tree.
- [`rising-sweep-1000/shared-timeline-drift.md`](./rising-sweep-1000/shared-timeline-drift.md)
  — the shared-timeline rule's 1,000-seed cadence drift (RISE-0MVO0UT10002J78S):
  the committed-baseline comparison, the like-for-like attribution against the
  parent epic's base commit, and the balance follow-up (RISE-0MVP7W0ZZ000PM3I).

Both directories hold a generated Markdown report and its machine-readable
JSON twin (`confirmed-clock-cadence.md` / `.json`).

## Per-mechanic comparison

- [`rising-sweep-250-latestDeath/`](./rising-sweep-250-latestDeath/confirmed-clock-cadence.md)
  and
  [`rising-sweep-250-progressiveFaceOff/`](./rising-sweep-250-progressiveFaceOff/confirmed-clock-cadence.md)
  — the end-to-end verification sweep (RISE-0MVM8CV06006B3AW): the same
  committed 250-seed batch played under each progression mechanic, with every
  match reaching a terminal end and no deadlock, illegal transition or masked
  stall. Under `progressiveFaceOff` the clock-cadence fields are inert by design
  (the death clock is bypassed), so its cadence is read from turns to end, the
  `last-slot` end-reason split, immediate face-offs and timeline shifts.

The `latestDeath` figures here reproduce the post-coexistence baseline recorded
by the unit suite; the delta against the older `confirmed-clock-cadence.json`
headline is the ordered-placement / symmetric-coexistence drift tracked in
RISE-0MVMX5GFK000AFFQ, not a regression from the new mechanic.

## Supporting-actors bonus (pre-support baselines)

The supporting-actors rule (RISE-0MVLHZW7B003XEHV) adds a per-slot face-off
bonus of `ceil(sum of the adjacent same-side helpers' base strengths / 2)`,
stacked with the +1 chronological bonus, up to **+3 per side per slot**, and it
never scores VP (the winner's side scores the loser's base strength). **Every
committed sweep in this directory (`rising-sweep-*`) predates the bonus**: the
reports were generated before the support slices landed, so their cadence
figures (boards per match, clock step, end-reason splits) measure a game
**without** support. The bonus never gates a placement — the dead-end
elimination conclusions hold structurally — but it changes face-off totals and
can shift the adversary's placement choices, so cadence may differ on the
support tree. Re-measurement is tracked in the harness slice
RISE-0MVPWP59I0039SCW; until it lands, treat every figure in this directory as
a **pre-support baseline**.
