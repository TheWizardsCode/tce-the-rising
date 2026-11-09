# Shared-timeline cadence drift (1,000 seeds)

> **Historical — recorded under the removed mechanic; retained as removal evidence.** The figures in this report were measured while the death-date clock mechanic was still in the tree (removed by RISE-0MVRZKAKN002SFWM). No build can play that mechanic any more; the report is kept as the evidence that motivated its removal.


Work item: **RISE-0MVO0UT10002J78S** — *Shared-rule sweep and cadence balance
report*, the balance-verification slice of **RISE-0MVNZXRMZ001EZTC** (enforce
shared-timeline order across both sides). Re-baselined by
**RISE-0MVPXMKZI001I8E8** under the parent **RISE-0MVP7W0ZZ000PM3I**.

This is **measurement only**: no rule changed. It records the cadence the
shared-timeline ordering rule produces, compares it with the committed
1,000-seed baseline, and separates the drift caused by this rule from the
drift that already existed.

> This sweep was measured with the **legacy-single** reference player — the constructive pre-seam opponent that never stacked contest cards.  Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy legacy-single --seeds <count> --write docs/balance/<directory>`.

## Reference status (re-baselined)

The post-shared-timeline cadence below is now the **accepted reference
baseline**: the producer accepted it on 2026-10-26 (**RISE-0MVP7W0ZZ000PM3I**),
recorded in
[`../shared-timeline-cadence-decision.md`](../shared-timeline-cadence-decision.md).
The `ff55ab4` and `cf3a228` columns are retained as **attribution history**,
not as comparison points. The residual drift against `ff55ab4` belongs to the
pre-existing coexistence gate grind, whose open mitigation track is
**RISE-0MVMX5GFK000AFFQ** — this report does not reopen that mitigation.

The committed `confirmed-clock-cadence.md` / `.json` in this directory are
regenerated on the re-baseline tree `f758c5e` (RISE-0MVPXMKZI001I8E8). The
acceptance-time `b129298` measurement — clock-cap 383 (38.3%), deck exhaustion
617 (61.7%), discards 39.39 / 39.05 per side, win rate 77.6%, end clock
1777.94, 149.81 player turns — is retained here for traceability; the
re-baseline tree reproduces the same picture, with the differences shown by
the drift columns being second-order sampling/harness drift rather than a
rule change.

## How to reproduce (historical)

These figures were measured on a tree that still carried the removed clock
mechanic (the recorded base commits). The per-run `--mechanic` flag has since
been removed (RISE-0MVRZKK34008WTXJ), so the current script always measures the
build-resolved mechanic; on today's tree the command below records the shipped
`progressiveFaceOff` cadence, not the historical one.

```bash
# Re-baseline tree (shared-timeline rule; refreshes the accepted artefacts):
npx vite-node scripts/rising-cadence-report.ts --seeds 1000 \
  --write docs/balance/rising-sweep-1000

# Like-for-like pre-change tree (the parent epic's base commit, cf3a228):
git worktree add --detach /tmp/rise-prechange cf3a228
cd /tmp/rise-prechange && ln -s <repo>/node_modules node_modules \
  && git submodule update --init core
npx vite-node scripts/rising-cadence-report.ts --seeds 1000
```

The historical runs pinned the removed death-clock loop explicitly; the
committed figures here were measured before that flag existed. Every formatted
figure is the like-for-like clock-era measurement for its tree — the same
mechanic the 250-seed committed batches recorded — and is retained as removal
evidence only.

## Dead-ends: zero in both runs

Both 1,000-seed runs (`rising-sweep-0` … `rising-sweep-999`) report **0**
illegal transitions, **0** masked stalls, **0** `stuck` ends and **0**
`turn-cap` ends. Every match ends on a rule-driven end (the 1916 clock cap or
deck exhaustion). The stricter shared-timeline rule creates no dead ends: the
discard escape hatch and grace-turn logic absorb it, exactly as they absorbed
the per-side rule.

## Required comparison — committed baseline vs post-change

The committed 1,000-seed baseline was generated at `ff55ab4` (per-side
ordering, before the coexistence gate). The post-change column is the
re-baseline tree `f758c5e` (the acceptance-time `b129298` figures are quoted
above).

| Metric | Committed baseline (`ff55ab4`) | Post-change (re-baseline `f758c5e`) | Drift |
| --- | --- | --- | --- |
| Ends at the `1916` clock cap | 957 (95.7%) | 379 (37.9%) | −57.8 pp |
| Ends by deck exhaustion | 43 (4.3%) | 621 (62.1%) | +57.8 pp |
| Average boards resolved | 4.403 | 3.571 | −0.83 |
| Median boards resolved | 4 | 3 | −1 |
| Single-board matches | 11 (1.1%) | 75 (7.5%) | +6.4 pp |
| Average end clock | 1908.16 (p50 1916) | 1771.26 (p50 1891) | −136.90 |
| Average match length (player turns) | 58.76 (p50 43) | 150.57 (p50 187) | +91.81 |
| Player win rate (ties count as wins) | 70.0% | 73.4% | +3.4 pp |
| Ties | 47 (4.7%) | 122 (12.2%) | +7.5 pp |
| Average victory points (player / adversary) | 8.60 / 5.85 | 9.68 / 6.45 | +1.08 / +0.60 |
| Discards per match — player | 8.59 | 39.78 | ×4.63 |
| Discards per match — adversary | 7.74 | 39.68 | ×5.13 |
| Seeds with ≥ 1 discard | 908 (90.8%) | 988 (98.8%) | +8.0 pp |
| Average per-board clock step | 167.88 (p50 147) | 168.65 (p50 147) | +0.77 |
| Stored-clock overshoot > `1916` | 0 | 0 | — |
| Raw winning-year overshoot > `1916` | 440 (44.0%) | 146 (14.6%) | −29.4 pp |
| Illegal transitions / masked stalls / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — |

## Like-for-like attribution — pre-change tree vs post-change

The comparison above conflates this rule with the coexistence gate
(RISE-0MVLFQGU7002K8KY), which already moved the cadence hugely and is tracked
in **RISE-0MVMX5GFK000AFFQ**. Re-running the identical seeds on the parent
epic's base commit (`cf3a228`, per-side ordering **with** coexistence) isolates
this rule's own effect:

| Metric | Pre-change (`cf3a228`) | Post-change (re-baseline `f758c5e`) | Drift |
| --- | --- | --- | --- |
| Ends at the `1916` clock cap | 155 (15.5%) | 379 (37.9%) | +22.4 pp |
| Ends by deck exhaustion | 845 (84.5%) | 621 (62.1%) | −22.4 pp |
| Average boards resolved | 1.473 | 3.571 | +2.10 |
| Median boards resolved | 1 | 3 | +2 |
| Single-board matches | 136 (13.6%) | 75 (7.5%) | −6.1 pp |
| Average end clock | 1507.02 (p50 1469) | 1771.26 (p50 1891) | +264.24 |
| Average match length (player turns) | 174.88 (p50 194) | 150.57 (p50 187) | −24.31 |
| Player win rate (ties count as wins) | 84.3% | 73.4% | −10.9 pp |
| Ties | 469 (46.9%) | 122 (12.2%) | −34.7 pp |
| Average victory points (player / adversary) | 3.21 / 2.02 | 9.68 / 6.45 | +6.47 / +4.43 |
| Discards per match — player | 52.58 | 39.78 | −12.80 |
| Discards per match — adversary | 52.47 | 39.68 | −12.79 |
| Seeds with ≥ 1 discard | 990 (99.0%) | 988 (98.8%) | −0.2 pp |
| Average per-board clock step | 229.48 (p50 300) | 168.65 (p50 147) | −60.83 |
| Raw winning-year overshoot > `1916` | 93 (9.3%) | 146 (14.6%) | +5.3 pp |
| Illegal transitions / masked stalls / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — |

## Reading

- **The shared-timeline rule eases, rather than worsens, the discard grind.**
  Against the pre-change tree the same rule cuts discards by ~12.8 per side per
  match, more than doubles the clock-cap share (15.5% → 37.9%), shortens
  matches by ~24 player turns and roughly halves single-board matches
  (13.6% → 7.5%). The combined timeline gives each side more ordered-legal
  slots instead of blocking one side on cards it can never answer.
- **The drift against the committed baseline is material on every metric the
  parent named** — discards per side (×4.6 / ×5.1), player win rate (+3.4 pp),
  average end clock (−137 years) and match length (+92 turns) — but its
  dominant cause is the coexistence gate already tracked in
  RISE-0MVMX5GFK000AFFQ: 62.1% of matches still end by deck exhaustion, not at
  1916, and most of the discard volume is the discard-through grind that item
  records.
- **Rules stay coherent.** No run records an illegal transition, a masked
  stall, a `stuck` transition or a `turn-cap` end; stored-clock overshoot stays
  at zero and every per-board step stays within the 300-year cap.

Because the cadence moved materially, the regenerated
`confirmed-clock-cadence.md` / `.json` artefacts in this directory are
committed, and the balance decision is recorded under **RISE-0MVP7W0ZZ000PM3I**
(discovered from RISE-0MVO0UT10002J78S) in
[`../shared-timeline-cadence-decision.md`](../shared-timeline-cadence-decision.md),
which also links the open coexistence item RISE-0MVMX5GFK000AFFQ.
