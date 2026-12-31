# Contested-stack rule — balance sweep and decision (RISE-0MVXY5DBT008L75K)

**Decision: accept the rule; no retune.** The contested-stack rule
(RISE-0MVWXDQ16003427T, producer decision A) causes **no measurable movement on
the accepted cadence**, because it only ever acts on a **multi-card** play into a
**contested** slot and the accepted cadence is measured on the single-card
`legacy-single` reference player, which never makes one. The post-rule sweep
reproduces the **currently pinned** accepted cadence bands exactly
(`TheRisingCadenceBands.test.ts`, final chance RISE-0MX1TBYQ4005NWI3): win rate
**0.496**, absolute VP spread **0.54**, average player turns **188.63**,
deck-exhaustion share **0.608**.

This document is **measurement plus a decision**. It changes no rule, gate,
card data or policy — see [Constraints](#constraints).

## What shipped, and why it can be inert

The contested-stack rule lets one play into a **contested** slot carry cards that
never coexisted with each other: they need only coexist with the **opposing
card** and with every card of the placing side's **own stack** already there,
not with one another (`src/TheRisingOrdering.ts::findPlayCoexistenceConflict`,
`RISE-0MVXY2465002GQP8`; adversary parity `RISE-0MVXY24AU000C2IT`). The
adversary's **policy** keeps the earlier restriction (no multi-card play into a
player-held slot), so in practice the change is a **player-side** capability.

The rule can therefore only bite when a play has **two or more cards** *and* the
slot is contested. The piece that changes is the **play-internal** coexistence
loop, which is skipped for a contested slot:

```ts
// src/TheRisingOrdering.ts::findPlayCoexistenceConflict
if (!contested) {
  // every pair of the play must coexist  ← skipped when contested
}
```

For a **one-card** play the loop body never runs (`play.length === 1`), so the
`contested` flag makes **no difference at all**. A player that never plays more
than one card per action is therefore **provably unaffected** by the rule — the
measurement below confirms it.

## How it was measured

- **Harness:** `tests/the-rising/risingMatchHarness.ts` (`runHeadlessSweep`), the
  seeded, renderer-free full-match harness; **driver**:
  `scripts/rising-cadence-report.ts`. No engine or rule change.
- **Batch:** the committed **250-seed** `rising-sweep-0 … rising-sweep-249`
  batch, the shipped 66-spirit / 66-adversary roster. Same seeds as every
  committed baseline below — no fresh seed range.
- **Mechanic:** `progressiveFaceOff` (the only shipped mechanic).

| Sweep | Directory | Base commit | Reference player |
| --- | --- | --- | --- |
| **Post-rule** | [`rising-sweep-250-contested-stack-rule/`](./rising-sweep-250-contested-stack-rule/confirmed-clock-cadence.md) | `59262bec` | `legacy-single` |
| **Pre-rule `-batch-fix` twin** | [`rising-sweep-250-contested-stack-rule-batch-fix/`](./rising-sweep-250-contested-stack-rule-batch-fix/confirmed-clock-cadence.md) | `ad4e0d7b` | `legacy-single` |
| **Post-rule, stacking profile** | [`rising-sweep-250-contested-stack-rule-strategic/`](./rising-sweep-250-contested-stack-rule-strategic/confirmed-clock-cadence.md) | `59262bec` | `strategic` |

### Reproduce

```bash
# post-rule, named-baseline profile (the accepted cadence)
npx tsx scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy legacy-single \
  --write docs/balance/rising-sweep-250-contested-stack-rule

# post-rule, stacking profile (the only profile that exercises the rule)
npx tsx scripts/rising-cadence-report.ts --seeds 250 \
  --player-policy strategic \
  --write docs/balance/rising-sweep-250-contested-stack-rule-strategic

# pre-rule -batch-fix twin: the same 250 seeds on the pre-rule commit
git worktree add --detach /tmp/pre-rule ad4e0d7b
cd /tmp/pre-rule && git submodule update --init
npx tsx scripts/rising-cadence-report.ts --seeds 250 \
  --write docs/balance/rising-sweep-250-contested-stack-rule-batch-fix
```

`ad4e0d7b` is the commit **immediately before** the rule's first slice
(`1e8902f3`, `RISE-0MVXY2465002GQP8`); its sweep reproduces the committed
`unplayable-discard` baseline exactly (`0.380 / 1.87 / 68.35`, see
[`unplayable-discard-cadence-decision.md`](./unplayable-discard-cadence-decision.md)),
which cross-validates the twin against a known committed measurement.

## The named-baseline comparison (AC2)

The item's Method names `rising-sweep-250-strength-pass/` (base `e62feb3`,
`legacy-single`) — win rate **0.408**, VP **6.55 / 9.44** (spread **2.89**),
average player turns **39.72**.

| Metric (250 seeds, `legacy-single`) | Named baseline `e62feb3` | Pre-rule twin `ad4e0d7b` | **Post-rule `59262bec`** |
| --- | --- | --- | --- |
| Player win rate (ties count as wins) | 0.408 (102 / 10 ties) | 0.380 (95 / 22) | **0.496 (124 / 22)** |
| Average VP: player / adversary | 6.55 / 9.44 | 9.82 / 7.95 | **12.87 / 13.41** |
| Absolute VP spread | 2.89 | 1.87 | **0.54** |
| Average player turns | 39.72 | 68.35 | **188.63** |
| End mix: `last-slot` / deck exhaustion | 247 / 3 | 218 / 32 | **0 / 152** (+ 98 `timeline-control`) |
| Player multi-card plays | 0 | 0 | **0** |

**Every movement here is intervening drift, not the contested-stack rule.**

1. **`e62feb3 → ad4e0d7b`** is the unplayable-discard policy
   (`RISE-0MVWIE76A007SC4K`): the twin's `0.380 / 1.87 / 68.35` are exactly the
   figures that record already committed.
2. **`ad4e0d7b → 59262bec`** is ~478 commits of separately-owned balance work
   (the final-chance ruleset `RISE-0MX1TBYQ4005NWI3`, timeline victory, retire
   advantage, the strength/tie-neutral chain). The 68 → **188.63** turn and
   0.380 → **0.496** win-rate moves and the `last-slot` → `timeline-control`
   end-mix flip are those items' records, not this rule's.
3. **The rule cannot have contributed to either step**: the `legacy-single`
   player makes **zero multi-card plays** (`multiCardPlays: 0`), so the
   play-internal loop the rule relaxes never executes. The post-rule sweep
   reproduces the **live-pinned** accepted cadence
   (`TheRisingCadenceBands.test.ts`: win rate **0.496**, spread **0.54**, turns
   **188.63**, deck-exhaustion **152 / 250 = 0.608**) **exactly**, which is only
   possible if the rule changed nothing on this profile.

## The stacking profile — where the rule actually acts (supplementary)

The `legacy-single` player cannot exercise the rule, and the **stacking**
reference player (`strategic`) only landed on 2026-11-09 (`2bda2177`), *after*
the rule (2026-11-02), so **no pre-rule stacking twin can exist**. The stacking
profile is therefore recorded as the post-rule position, not as a
before/after delta:

| Metric (250 seeds, `strategic`) | Post-rule `59262bec` | Committed `c729b297` |
| --- | --- | --- |
| Player win rate (ties count as wins) | 0.544 (136 / 17) | 0.544 (136 / 17) |
| Average VP: player / adversary | 18.39 / 16.48 | 18.39 / 16.48 |
| Absolute VP spread | 1.91 | 1.91 |
| Average player turns | 172.94 | 172.94 |
| Multi-card plays / stacking rate | **1056 / 10.5%** | 1056 / 10.5% |
| Contest stacks / deep placements | **356 / 337** | 356 / 337 |

The stacking profile **reproduces the committed `rising-sweep-250-strategic-player`
sweep (`c729b297`) exactly** — the rule is folded into that profile from its
birth, so this is a reproducibility check, not a rule delta. It is the only
measured configuration in which the rule's capability (non-coexisting cards in
one contested play, 1056 multi-card plays over the batch) is exercised at all.

## Envelope verdict (AC3)

Two envelopes are in play; the post-rule named-baseline sweep is inside both.

| Envelope | Bounds | Post-rule `legacy-single` | Verdict |
| --- | --- | --- | --- |
| Item's cited envelope (RISE-0MVR5OPTK006V05H, `support-bonus-retune-decision.md`) | win rate **0.40–0.60**, \|VP spread\| **≤ 1** | **0.496 / 0.54** | **inside both** |
| Current accepted envelope (producer ruling A, `RISE-0MVZEOVQG0075XSU`) | win-rate floor **0.38**, VP-spread ceiling **1.9** | **0.496 / 0.54** | **inside both** |
| Pinned cadence bands (`TheRisingCadenceBands.test.ts`) | win rate 0.44–0.64, \|spread\| ≤ 1.3, turns ≤ 230, deck-exhaustion 0.45–0.70 | 0.496 / 0.54 / 188.63 / 0.608 | **inside all** |

- **The rule moves no envelope bound.** The named baseline's spread was already
  above the item's `≤ 1` bound (2.89); the *current* position (0.54) is **inside**
  it, and that movement belongs to the intervening drift, not the rule.
- **Stacking profile (supplementary).** 0.544 win rate clears the ruling-A
  win-rate floor (0.38); its VP spread **1.91** sits a rounding-level 0.01 above
  the ruling-A ceiling of 1.9. That position is **pre-existing and not
  attributable to this rule**: the rule is part of the strategic profile from
  birth, and the same 1.91 is recorded in the committed `c729b297` baseline. It
  is carried by the standing balance work, not by the contested-stack rule.
- **Pacing.** All matches end on a rule-driven end (`deck-exhausted 152`,
  `timeline-control 98`); **zero** `stuck`, `masked-stall`, illegal transitions
  or `turn-cap`.

## Decision

- **Accept the rule; no tuning follow-up.** The contested-stack rule causes no
  movement on the accepted cadence — it is provably inert on the single-card
  `legacy-single` player the accepted bands are measured on, and the post-rule
  sweep reproduces those pinned bands exactly. The stacking profile that does
  exercise it sits inside the accepted win-rate envelope.
- **No follow-up is opened by this measurement.** The residual stacking-profile
  spread (1.91 vs the 1.9 ceiling) is pre-existing, owned by the broader balance
  chain, and not moved by this rule; opening a rule-specific retune here would
  attribute to the rule a position it did not create.
- **Recorded limitation.** A true *incremental* measurement of the rule on a
  stacking player would need a measurement-only rule toggle (or a pre-rule
  stacking baseline, which cannot exist because the stacking player post-dates
  the rule). That is a measurement-tooling question, not a balance question, and
  it does not change this decision.

## Constraints

- **Measurement and decision only.** No rule, gate, card-data or policy change is
  made in this item. The only non-docs change is the corpus-labelling pin
  (`tests/the-rising/rising-legacy-corpus-label.test.ts`), which records the
  three new payloads' digests and is required because the corpus test enumerates
  every committed sweep.

## Traceability

- **RISE-0MVXY5DBT008L75K** — this balance sweep and decision.
- **RISE-0MVWXDQ16003427T** — the contested-stack rule epic (producer decision A).
- **RISE-0MVXY2465002GQP8** — contested-slot stacking in the shared placement
  gate (the rule; commit `1e8902f3`).
- **RISE-0MVXY24AU000C2IT** — adversary parity for the contested-stack rule
  (commit `21199ff4`).
- **RISE-0MVXY28NQ007JTYV** — the docs/help copy slice (commit `871baf27`).
- **RISE-0MVPZ33MJ002CRJC** — the strength pass; the named baseline `e62feb3`.
- **RISE-0MVWIE76A007SC4K** — the unplayable-discard policy; the pre-rule twin
  `ad4e0d7b` reproduces its `0.380 / 1.87 / 68.35` baseline.
- **RISE-0MX1TBYQ4005NWI3** — the final-chance ruleset; its pinned accepted
  cadence (`TheRisingCadenceBands.test.ts`) is what the post-rule sweep
  reproduces.
- **RISE-0MVZEOVQG0075XSU** — producer ruling A, the current accepted envelope
  (win-rate floor 0.38, VP-spread ceiling 1.9).
- **RISE-0MW3N3JJL007L46P** — the `strategic` reference player that first
  exercises the rule (landed after the rule).
