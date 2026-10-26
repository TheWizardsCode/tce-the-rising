# Shared-timeline cadence drift (1,000 seeds)

Work item: **RISE-0MVO0UT10002J78S** — *Shared-rule sweep and cadence balance
report*, the balance-verification slice of **RISE-0MVNZXRMZ001EZTC** (enforce
shared-timeline order across both sides).

This is **measurement only**: no rule changed. It records the cadence the
shared-timeline ordering rule produces, compares it with the committed
1,000-seed baseline, and separates the drift caused by this rule from the
drift that already existed. The producer decides what to do about it in
**RISE-0MVP7W0ZZ000PM3I** (discovered from this item).

## How to reproduce

```bash
# Post-change tree (shared-timeline rule):
npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --mechanic latestDeath \
  --write docs/balance/rising-sweep-1000

# Like-for-like pre-change tree (the parent epic's base commit, cf3a228):
git worktree add --detach /tmp/rise-prechange cf3a228
cd /tmp/rise-prechange && ln -s <repo>/node_modules node_modules \
  && git submodule update --init core
npx vite-node scripts/rising-cadence-report.ts --seeds 1000 --mechanic latestDeath
```

`--mechanic latestDeath` pins the confirmed death-clock loop. The committed
baseline predates the `--mechanic` flag (the build default is now
`progressiveFaceOff`, whose clock fields are inert), so `latestDeath` is the
like-for-like mechanic for every figure here — the same one the 250-seed
committed batches record.

## Dead-ends: zero in both runs

Both 1,000-seed runs (`rising-sweep-0` … `rising-sweep-999`) report **0**
illegal transitions, **0** masked stalls, **0** `stuck` ends and **0**
`turn-cap` ends. Every match ends on a rule-driven end (the 1916 clock cap or
deck exhaustion). The stricter shared-timeline rule creates no dead ends: the
discard escape hatch and grace-turn logic absorb it, exactly as they absorbed
the per-side rule.

## Required comparison — committed baseline vs post-change

The committed 1,000-seed baseline was generated at `ff55ab4` (per-side
ordering, before the coexistence gate). The post-change tree is `b129298`.

| Metric | Committed baseline (`ff55ab4`) | Post-change (`b129298`) | Drift |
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

## Like-for-like attribution — pre-change tree vs post-change

The comparison above conflates this rule with the coexistence gate
(RISE-0MVLFQGU7002K8KY), which already moved the cadence hugely and is tracked
in **RISE-0MVMX5GFK000AFFQ**. Re-running the identical seeds on the parent
epic's base commit (`cf3a228`, per-side ordering **with** coexistence) isolates
this rule's own effect:

| Metric | Pre-change (`cf3a228`) | Post-change (`b129298`) | Drift |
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

## Reading

- **The shared-timeline rule eases, rather than worsens, the discard grind.**
  Against the pre-change tree the same rule cuts discards by ~13 per side per
  match, more than doubles the clock-cap share (15.5% → 38.3%), shortens
  matches by ~25 player turns and roughly halves single-board matches. The
  combined timeline gives each side more ordered-legal slots instead of
  blocking one side on cards it can never answer.
- **The drift against the committed baseline is material on every metric the
  parent named** — discards per side (×4.6 / ×5.1), player win rate (+7.6 pp),
  average end clock (−130 years) and match length (+91 turns) — but its
  dominant cause is the coexistence gate already tracked in
  RISE-0MVMX5GFK000AFFQ: 61.7% of matches still end by deck exhaustion, not at
  1916, and most of the discard volume is the discard-through grind that item
  records.
- **Rules stay coherent.** No run records an illegal transition, a masked
  stall, a `stuck` transition or a `turn-cap` end; stored-clock overshoot stays
  at zero and every per-board step stays within the 300-year cap.

Because the cadence moved materially, the regenerated
`confirmed-clock-cadence.md` / `.json` artefacts in this directory are
committed, and the balance decision is filed as **RISE-0MVP7W0ZZ000PM3I**
(discovered from RISE-0MVO0UT10002J78S), which also links the coexistence item
RISE-0MVMX5GFK000AFFQ.
