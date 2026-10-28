# Balance evidence

Measurement reports for **1916: The Rising**. Every document here is
*evidence*: it records seeded, reproducible figures from the headless match
harness (`tests/the-rising/risingMatchHarness.ts`) via
`scripts/rising-cadence-report.ts`. No document here changes a rule — a retune
decision is a separate, linked work item.

Reproduce any sweep:

```bash
npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --mechanic latestDeath --write docs/balance/rising-sweep-1000
npx vite-node scripts/rising-cadence-report.ts --seeds 250 --mechanic latestDeath --write docs/balance/rising-sweep-250
npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --mechanic latestDeath --json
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
- [`shared-timeline-cadence-decision.md`](./shared-timeline-cadence-decision.md) —
  the accepted decision (2026-10-26, RISE-0MVP7W0ZZ000PM3I): **accept and
  re-baseline** after the shared-timeline ordering rule. The accepted
  post-rule figures now **supersede `ff55ab4` as the reference baseline**;
  `ff55ab4` survives only as attribution history, and the open coexistence
  drift stays with RISE-0MVMX5GFK000AFFQ.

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
  retained 250-seed committed sweep (the batch the unit suite runs), re-baselined
  on the post-shared-timeline tree by RISE-0MVPXMKZI001I8E8; the suite's pinned
  cadence targets are anchored to this batch.
- [`rising-sweep-1000/`](./rising-sweep-1000/confirmed-clock-cadence.md) — the
  1,000-seed sweep required by the dead-end elimination acceptance criteria,
  regenerated on the post-shared-timeline re-baseline tree as the accepted
  reference.
- [`rising-sweep-1000/shared-timeline-drift.md`](./rising-sweep-1000/shared-timeline-drift.md)
  — the shared-timeline rule's 1,000-seed cadence drift (RISE-0MVO0UT10002J78S):
  the committed-baseline comparison, the like-for-like attribution against the
  parent epic's base commit, and the balance follow-up (RISE-0MVP7W0ZZ000PM3I),
  whose accept-and-re-baseline outcome is recorded in
  [`shared-timeline-cadence-decision.md`](./shared-timeline-cadence-decision.md).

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

  **These two reports are the pre-support baseline** (generated before the
  supporting-actors slices landed). The support trees' like-for-like
  re-measurements are the `-support` directories below.

  The `latestDeath` figures here reproduce the post-coexistence baseline recorded
  by the unit suite; the delta against the older `confirmed-clock-cadence.json`
  headline is the ordered-placement / symmetric-coexistence drift tracked in
  RISE-0MVMX5GFK000AFFQ, not a regression from the new mechanic.

The third build-time mechanic, `instantFaceOff` (RISE-0MVN2V6YO002AHL4), reuses
the immediate cadence and the `progressiveFaceOff` end condition, so its cadence
is read the same way — turns to end, the `last-slot` end-reason split, immediate
face-offs and timeline shifts — with its disposal rule (every resolved card
leaves the board: the loser to its owner's discard pile, the winner to the
bottom of its owner's draw deck) recorded separately. Its committed 250-seed
sweep lands with the validation-sweep child RISE-0MVPXOHUW0084KDL; until then
no `instantFaceOff` figures are quoted here rather than guessed.

## Supporting-actors bonus — pre-support baseline and post-support re-measurement

The supporting-actors rule (RISE-0MVLHZW7B003XEHV) adds a per-slot face-off
bonus of `ceil(sum of the adjacent same-side helpers' base strengths / 2)`,
stacked with the +1 chronological bonus, up to **+3 per side per slot**, and it
never scores VP (the winner's side scores the loser's base strength). The
bonus never gates a placement — the dead-end elimination conclusions hold
structurally — but it changes face-off totals and shifts the adversary's
placement choices, so cadence moves on the support tree.

The post-support re-measurement (RISE-0MVPWP59I0039SCW) replays the **same**
250-seed committed batch through the same report script:

- [`rising-sweep-250-latestDeath-support/`](./rising-sweep-250-latestDeath-support/confirmed-clock-cadence.md)
- [`rising-sweep-250-progressiveFaceOff-support/`](./rising-sweep-250-progressiveFaceOff-support/confirmed-clock-cadence.md)

The reports name their base commit as `54c1625-dirty` because they were
generated on the support tree (`54c1625`) with that slice's test/documentation
changes in progress; those changes touch no rule, so the figures are exactly
what the committed support tree plays.

### Observed swing (250-seed batch, pre-support → post-support)

| Metric | `latestDeath` pre | `latestDeath` post | `progressiveFaceOff` pre | `progressiveFaceOff` post |
| --- | --- | --- | --- | --- |
| Average boards resolved | 1.37 | 3.65 | 0 | 0 |
| Ends at the 1916 clock cap | 39 (15.6%) | 104 (41.6%) | 0 | 0 |
| Ends by deck exhaustion | 211 (84.4%) | 146 (58.4%) | 0 | 1 |
| Ends on the `last-slot` rule | 0 | 0 | 250 | 249 |
| Player wins (ties count as wins) / ties | 208 / 117 | 171 / 27 | 119 / 20 | 125 / 18 |
| Player win rate | 0.832 | 0.684 | 0.476 | 0.500 |
| Average VP: player / adversary | 2.90 / 2.02 | 9.36 / 7.35 | 4.50 / 4.95 | 7.61 / 7.65 |
| Average immediate face-offs per match | — | — | 5.35 | 8.24 |
| Average timeline shifts per match | — | — | 0.68 | 1.03 |
| Average player turns per match | 172.84 | 147.10 | 26.05 | 35.86 |

**Verdict — material.** Support raises the recorded score spread substantially
(average victory points roughly triple under `latestDeath` and rise ~70% under
`progressiveFaceOff`) and shifts the match mix: `latestDeath` matches now last
more boards and end at the 1916 cap far more often, while ties collapse
(`latestDeath` 117 → 27) and the player's win rate falls 0.83 → 0.68 as the
adversary's supported totals hold more slots. `progressiveFaceOff` resolves
more contests per match (immediate face-offs 5.35 → 8.24) and splits the wins
almost evenly (0.50). This is the expected consequence of a bonus that can add
up to +3 per side per slot, not a bug; the tuning follow-up (if the producer
wants a tighter spread) is tracked as RISE-0MVR5OPTK006V05H.

No dead-ends, illegal transitions, `masked-stall` or `turn-cap` ends appear in
either post-support sweep — the discard escape still keeps every match moving.
