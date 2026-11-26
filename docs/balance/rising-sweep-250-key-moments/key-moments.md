# Key-moments 1–2 strength-range balance sweep

Generated 2026-11-26T11:00:04.993Z from base commit `1582b55d` by `scripts/rising-moments-sweep.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved)
- Player policy: **strategic** (the reference opponent)
- Baseline arm: figure-only decks; reference player without moments (re-run on the same seeds and tree as the baseline-drift mitigation)
- Moments arm: composed figure+moment decks both sides; shipped adversary moment rung + gated reference player moment rung (win-first)
- Strength range: **1-2**; per-figure cap: **1**
- Moments decks: **12** player cards + **12** adversary cards
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --write docs/balance/rising-sweep-250-key-moments`

The baseline arm is re-run on the same seeds and tree as the moments arm, so the before/after comparison is like-for-like on this tree (the item's baseline-drift mitigation); it is not the historical committed clock-era baseline, whose mechanic has since changed.

## 1. Tie / mutual-destruction interaction

| Measure | Baseline | Moments |
|---|---|---|
| Face-offs resolved | 7052 | 8538 |
| Tie (mutual destruction) face-offs | 1833 | 2214 |
| Tie rate | 26.0% | 25.9% |
| Mean player total | 2.9073 | 2.5596 |
| Mean adversary total | 2.362 | 2.1924 |
| Mean |total margin| | 1.558 | 1.2871 |
| Tie-rate delta | — | -0.06 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1833 | 2214 |
| 1 | 2863 | 3638 |
| 2 | 1299 | 1651 |
| 3+ | 1057 | 1035 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5219 | 6324 |
| Mean attrition damage (losing base strength) | 1.7147 | 1.6093 |
| Mean attenuation budget (winning base strength) | 3.201 | 2.9815 |
| Cards removed (face-off aftermath) | 11982 | 13404 |
| Mean removals per face-off | 1.6991 | 1.5699 |
| Removals — player figures | 6138 | 6643 |
| Removals — adversary figures | 5451 | 6428 |
| Mean attrition-damage delta | — | -0.1054 |
| Mean attenuation-budget delta | — | -0.2195 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 49 |
| `−N` reductions that removed a figure | 0 | 24 |
| `−N` removal rate | 0.0% | 49.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 6 |
| Avg VP conceded — reduced adversary figure | 0 | 1 |
| Avg VP conceded — unreduced adversary figure | 1.4827 | 1.4777 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 52.4% | 84.4% |
| Adversary win rate | 47.6% | 15.6% |
| Match-level ties | 11 | 10 |
| Average player VP | 15.924 | 21.096 |
| Average adversary VP | 14.52 | 14.044 |
| VP spread (player − adversary) | 1.404 | 7.052 |
| Player win-rate delta | — | +32.00 pp |
| Adversary win-rate delta | — | -32.00 pp |

- Adversary moment plays: **228** across the batch
- Player moment plays: **344** across the batch
- Moments of each polarity: single-person 484, two-person 88
- Moment targets: spirit-side figures 337, adversary-side figures 235

## Dead-ends and legality

| Measure | Baseline | Moments |
|---|---|---|
| Stuck outcomes | 0 | 0 |
| Turn-cap outcomes | 0 | 0 |
| Matches with a masked stall | 0 | 0 |
| Seeds with illegal transitions | 0 | 0 |

## Decision

_To be recorded on the work item._

MEASUREMENT-ONLY: this report changes no rule. Any recommended follow-up (tie mitigation, value tweak, cap enforcement) is a separate work item.
