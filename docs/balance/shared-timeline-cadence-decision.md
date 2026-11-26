# Shared-timeline cadence: accepted re-baseline decision

Work items: **RISE-0MVP7W0ZZ000PM3I** — *Re-baseline cadence after the shared-timeline
ordering rule* (the decision and the re-baseline it authorises); **RISE-0MVO0UT10002J78S** —
*Shared-rule sweep and cadence balance report* (the 1,000-seed measurement this decision
rests on); epic **RISE-0MVNZXRMZ001EZTC** (enforce shared-timeline order across both sides).

This document is the durable record of the producer's decision of **2026-10-26**, so the
re-baseline commit has an authoritative citation and the acceptance is not buried in
work-item comments. It mirrors the structure of
[`confirmed-clock-cadence-decision.md`](./confirmed-clock-cadence-decision.md).

## The decision (producer, 2026-10-26)

**Accept and re-baseline** (option (a)), **including a refresh of the committed 250-seed
artefacts** (option (i)).

- The post-shared-timeline figures below become the **accepted reference baseline**.
- `ff55ab4` **stops being the comparison point** and survives only as attribution history.
- The residual drift against `ff55ab4` belongs to the pre-existing coexistence gate grind,
  which **remains open in RISE-0MVMX5GFK000AFFQ** and keeps its own mitigation track; this
  decision does not double-track that mitigation.
- Re-baselining `docs/balance/rising-sweep-1000/`, `docs/balance/rising-sweep-250/` and the
  cadence targets (then in a 250-seed sweep spec, retired with the
  RISE-0MWKP0SOS003607R test purge) is delivered as one
  committed change by **RISE-0MVPXMKZI001I8E8**, citing the parent item RISE-0MVP7W0ZZ000PM3I
  and this record.

The decision is recorded on RISE-0MVP7W0ZZ000PM3I with the 1,000-seed evidence it rests on;
the accepted behaviour is that item's AC target from here on.

> **Resolved 2026-10-30 (RISE-0MVMX5GFK000AFFQ).** The coexistence-gate drift this decision
deferred is now mitigated and re-baselined on a **fresh 1,000-seed sweep** — the path this
record's "[what would overturn this decision](#what-would-overturn-this-decision)" section
requires. See
[`coexistence-discard-cadence-decision.md`](./coexistence-discard-cadence-decision.md) and
the committed
[`rising-sweep-1000-post-coexistence/`](./rising-sweep-1000-post-coexistence/confirmed-clock-cadence.md):
on the shipping tree 975/1,000 matches end on the `last-slot` rule, 25/1,000 by deck
exhaustion (2.5%) and 0 at the retired clock cap, with 3.07 / 3.12 discards per match. The
figures in this record remain the acceptance-time evidence and are unchanged.

## How it was measured

- Driver: `tests/the-rising/risingMatchHarness.ts` (`runHeadlessMatch`) — the seeded,
  renderer-free full-match harness.
- Report: `scripts/rising-cadence-report.ts`, which emits the cadence statistics.
- Samples: **1,000 seeds** (`rising-sweep-0` … `rising-sweep-999`); deck: the shipped
  66-spirit roster (`src/data/adversaries.json`); mechanic: the **removed death-date
  clock loop** — historical, recorded under the removed mechanic and retained as removal
  evidence (RISE-0MVRZKAKN002SFWM). The current script measures the build-resolved
  mechanic, so these figures cannot be regenerated on today's tree.  All pre-change
  sweep figures were measured with the **`legacy-single`** reference player — the
  constructive pre-seam opponent that never stacked contest cards (RISE-0MW3N3KUR003RUD6).
- Post-change tree: `b129298` (acceptance-time measurement); re-baseline tree: `f758c5e`
  (RISE-0MVPXMKZI001I8E8 — the tree the committed artefacts are regenerated on); committed
  baseline tree: `ff55ab4`; like-for-like pre-change tree: `cf3a228` (per-side ordering
  **with** the coexistence gate).
- Reproduce:

  ```bash
  # Re-baseline tree (shared-timeline rule; refreshes the accepted artefacts):
  # historical — run on a tree that still carried the removed clock mechanic.
  npx vite-node scripts/rising-cadence-report.ts --seeds 1000 \
    --write docs/balance/rising-sweep-1000

  # Like-for-like pre-change tree (the parent epic's base commit):
  git worktree add --detach /tmp/rise-prechange cf3a228
  cd /tmp/rise-prechange && ln -s <repo>/node_modules node_modules \
    && git submodule update --init core
  npx vite-node scripts/rising-cadence-report.ts --seeds 1000
  ```

- Raw data: [`rising-sweep-1000/confirmed-clock-cadence.md`](./rising-sweep-1000/confirmed-clock-cadence.md)
  / [`.json`](./rising-sweep-1000/confirmed-clock-cadence.json) (re-baseline tree; the
  acceptance-time `b129298` measurement is retained in the attribution tables below) and
  the comparison in
  [`rising-sweep-1000/shared-timeline-drift.md`](./rising-sweep-1000/shared-timeline-drift.md).

## Accepted 1,000-seed headline figures (re-baseline tree, `f758c5e`)

| Metric | Value |
| --- | --- |
| Matches | 1000 |
| Average boards resolved | 3.57 |
| Median boards resolved | 3 |
| Single-board matches | 75 (7.5%) |
| Ends at 1916 clock cap | 379 (37.9%) |
| Ends by deck exhaustion | 621 (62.1%) |
| Matches overshooting 1916 (stored clock) | 0 (0.0%) |
| Matches overshooting 1916 (raw winning year) | 146 (14.6%) |
| Average per-board clock step | 168.65 years |
| Max per-board clock step | 300 years |
| Average end clock | 1771.26 (p50 1891, max 1916) |
| Average match length (player turns) | 150.57 (p50 187, p90 195, max 198) |
| Player win rate (ties count as wins) | 73.4% — 734 wins, 122 ties |
| Average victory points (player / adversary) | 9.68 / 6.45 |
| Discards per match (player / adversary) | 39.78 / 39.68 |
| Illegal transitions / masked stalls / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 |

These are the reference figures recorded by the committed
`docs/balance/rising-sweep-1000/` artefacts and anchored by the re-pinned 250-seed targets that
lived in the then-current 250-seed sweep spec (RISE-0MVPXMKZI001I8E8; retired with the
RISE-0MWKP0SOS003607R test purge). The producer's
acceptance was decided on the `b129298` measurement; the tree advanced **27 commits** of rule
and harness work before the re-baseline (including RISE-0MVPXOELJ0039KAL), so the reference
is refreshed to the shipping tree the artefacts record. The picture is unchanged in
substance — zero dead-ends, roughly two-fifths of matches at the 1916 cap and the rest by
deck exhaustion (the coexistence grind in RISE-0MVMX5GFK000AFFQ), ~39.7 discards per side
per match, a 73.4% player win rate, a 1771 average end clock and 150.6 player turns — so the
decision stands; only the reference figures move. The `b129298` acceptance-time figures
remain below as attribution history.

## Committed-baseline comparison (acceptance-time, `b129298` as post-change) — `ff55ab4` → `b129298`

| Metric | Committed baseline (`ff55ab4`) | Post-change (`b129298`, acceptance-time) | Drift |
| --- | --- | --- | --- |
| Ends at the `1916` clock cap | 957 (95.7%) | 383 (38.3%) | −57.4 pp |
| Ends by deck exhaustion | 43 (4.3%) | 617 (61.7%) | +57.4 pp |
| Average boards resolved | 4.403 | 3.576 | −0.83 |
| Median boards resolved | 4 | 3 | −1 |
| Single-board matches | 11 (1.1%) | 61 (6.1%) | +5.0 pp |
| Average end clock | 1908.16 (p50 1916) | 1777.94 (p50 1891) | −130.22 |
| Average match length (player turns) | 58.76 (p50 43) | 149.81 (p50 187) | +91.05 |
| Player win rate (ties count as wins) | 70.0% | 77.6% | +7.6 pp |
| Ties | 47 (4.7%) | 118 (11.8%) | +7.1 pp |
| Average victory points (player / adversary) | 8.60 / 5.85 | 8.68 / 5.11 | +0.08 / −0.74 |
| Discards per match — player | 8.59 | 39.39 | ×4.59 |
| Discards per match — adversary | 7.74 | 39.05 | ×5.05 |
| Seeds with ≥ 1 discard | 908 (90.8%) | 987 (98.7%) | +7.9 pp |
| Average per-board clock step | 167.88 (p50 147) | 170.29 (p50 147) | +2.41 |
| Stored-clock overshoot > `1916` | 0 | 0 | — |
| Raw winning-year overshoot > `1916` | 440 (44.0%) | 129 (12.9%) | −31.1 pp |
| Illegal transitions / masked stalls / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — |

## Like-for-like attribution (acceptance-time) — `cf3a228` → `b129298`

The comparison above conflates this rule with the coexistence gate
(RISE-0MVLFQGU7002K8KY). Re-running the **same** seeds on the parent epic's base commit
(`cf3a228`, per-side ordering **with** coexistence) isolates this rule's own effect:

| Metric | Pre-change (`cf3a228`) | Post-change (`b129298`, acceptance-time) | Drift |
| --- | --- | --- | --- |
| Ends at the `1916` clock cap | 155 (15.5%) | 383 (38.3%) | +22.8 pp |
| Ends by deck exhaustion | 845 (84.5%) | 617 (61.7%) | −22.8 pp |
| Average boards resolved | 1.473 | 3.576 | +2.10 |
| Median boards resolved | 1 | 3 | +2 |
| Single-board matches | 136 (13.6%) | 61 (6.1%) | −7.5 pp |
| Average end clock | 1507.02 (p50 1469) | 1777.94 (p50 1891) | +270.92 |
| Average match length (player turns) | 174.88 (p50 194) | 149.81 (p50 187) | −25.07 |
| Player win rate (ties count as wins) | 84.3% | 77.6% | −6.7 pp |
| Ties | 469 (46.9%) | 118 (11.8%) | −35.1 pp |
| Average victory points (player / adversary) | 3.21 / 2.02 | 8.68 / 5.11 | +5.47 / +3.09 |
| Discards per match — player | 52.58 | 39.39 | −13.20 |
| Discards per match — adversary | 52.47 | 39.05 | −13.42 |
| Seeds with ≥ 1 discard | 990 (99.0%) | 987 (98.7%) | −0.3 pp |
| Average per-board clock step | 229.48 (p50 300) | 170.29 (p50 147) | −59.19 |
| Raw winning-year overshoot > `1916` | 93 (9.3%) | 129 (12.9%) | +3.6 pp |
| Illegal transitions / masked stalls / `stuck` / `turn-cap` | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | — |

## Why accept rather than mitigate

- **The shared-timeline rule eases, rather than worsens, the grind.** Against the
  like-for-like pre-change tree it cuts discards by ~12.8 per side per match, more than
  doubles the clock-cap share (15.5% → 37.9%), shortens matches by ~24 player turns and
  roughly halves single-board matches (13.6% → 7.5%). The combined timeline gives each side
  more ordered-legal slots instead of blocking one side on cards it can never answer.
- **The drift against the old committed baseline is real but not this rule's fault.** Its
  dominant cause is the coexistence gate already tracked in RISE-0MVMX5GFK000AFFQ: 62.1% of
  matches still end by deck exhaustion rather than at 1916, and most of the discard volume
  is the discard-through grind that item records.
- **Rules stay coherent.** Both 1,000-seed runs record zero illegal transitions, zero masked
  stalls, zero `stuck` ends and zero `turn-cap` ends; stored-clock overshoot stays at zero
  and every per-board step stays within the 300-year cap. This is a pacing decision, not a
  rule defect — so recording the truthful post-rule cadence is preferable to blocking on a
  mitigation owned elsewhere.

## Scope of this decision

- The 250-seed committed artefacts are refreshed by **RISE-0MVPXMKZI001I8E8** (option (i)):
  the unit suite runs that batch, so its committed evidence must not stay at `ff55ab4`.
- The cadence targets (then in the 250-seed sweep spec) were re-pinned to the
  accepted behaviour in that same change; no assertion was loosened. That spec was
  retired with the RISE-0MWKP0SOS003607R test purge, so the targets are currently
  unpinned (restoration tracked by RISE-0MWX1XQJH001NUUY).
- **No rule, test or generated artefact is modified by the decision record itself.**

## What would overturn this decision

- A future rule change that materially moves these figures (e.g. the coexistence mitigation
  landing under RISE-0MVMX5GFK000AFFQ) requires a **fresh 1,000-seed sweep and a new
  re-baseline**, not a silent drift: re-run the reproduction command above and re-decide on
  the new evidence.
- Re-opening **RISE-0MVP7W0ZZ000PM3I** overturns the acceptance; `ff55ab4` would then become
  the comparison point again and the 250-seed refresh would be withdrawn.
- A material cadence regression that a mitigation is meant to fix is decided on that
  mitigation item, not by editing this record.

## Traceability

- **RISE-0MVP7W0ZZ000PM3I** — decision and cadence re-baseline after the shared-timeline rule
  (owner of this decision).
- **RISE-0MVO0UT10002J78S** — 1,000-seed shared-rule sweep and cadence balance report
  (measurement; source of the comparison and like-for-like tables).
- **RISE-0MVNZXRMZ001EZTC** — epic: enforce shared-timeline order across both sides.
- **RISE-0MVMX5GFK000AFFQ** — coexistence dead-end grind: the track for the dominant
  pre-existing cadence drift, **resolved and re-baselined** on 2026-10-30
  ([`coexistence-discard-cadence-decision.md`](./coexistence-discard-cadence-decision.md)).
- **RISE-0MVPXMKZI001I8E8** — child: re-baseline the committed sweeps and cadence targets in
  one change (implementing this decision).
- **RISE-0MVPXMMG6000WIP2** — child: verify the accepted baseline after the re-baseline lands.
- **RISE-0MVJZB2HT00239HH** /
  [`confirmed-clock-cadence-decision.md`](./confirmed-clock-cadence-decision.md) — the
  earlier clock retune decision (300-year step cap + 1916 clamp) this cadence sits on.
- Evidence: [`rising-sweep-1000/shared-timeline-drift.md`](./rising-sweep-1000/shared-timeline-drift.md),
  [`rising-sweep-1000/confirmed-clock-cadence.md`](./rising-sweep-1000/confirmed-clock-cadence.md)
  and [`.json`](./rising-sweep-1000/confirmed-clock-cadence.json).

DECISION-RECORD: this document changes no rule; the re-baseline it authorises is
RISE-0MVPXMKZI001I8E8.
