# Key-moments 1–2 strength-range balance sweep

Generated 2026-11-23T00:02:28.131Z from base commit `e1f2e1e` by `scripts/rising-moments-sweep.ts`.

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
| Face-offs resolved | 7257 | 8320 |
| Tie (mutual destruction) face-offs | 2363 | 2775 |
| Tie rate | 32.6% | 33.4% |
| Mean player total | 2.6676 | 2.5499 |
| Mean adversary total | 2.2994 | 2.1579 |
| Mean |total margin| | 1.3295 | 1.2044 |
| Tie-rate delta | — | +0.79 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1878 | 2263 |
| 1 | 3169 | 3629 |
| 2 | 1359 | 1572 |
| 3+ | 851 | 856 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 4894 | 5545 |
| Mean attrition damage (losing base strength) | 1.6295 | 1.5693 |
| Mean attenuation budget (winning base strength) | 3.3974 | 3.2036 |
| Cards removed (face-off aftermath) | 12160 | 13249 |
| Mean removals per face-off | 1.6756 | 1.5924 |
| Removals — player figures | 6078 | 6402 |
| Removals — adversary figures | 5458 | 6324 |
| Mean attrition-damage delta | — | -0.0602 |
| Mean attenuation-budget delta | — | -0.1938 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 48 |
| `−N` reductions that removed a figure | 0 | 21 |
| `−N` removal rate | 0.0% | 43.8% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 3 |
| Avg VP conceded — reduced adversary figure | 0 | 1.3333 |
| Avg VP conceded — unreduced adversary figure | 1.5973 | 1.6157 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 56.0% | 86.4% |
| Adversary win rate | 44.0% | 13.6% |
| Match-level ties | 16 | 10 |
| Average player VP | 16.772 | 21.608 |
| Average adversary VP | 15.128 | 13.2 |
| VP spread (player − adversary) | 1.644 | 8.408 |
| Player win-rate delta | — | +30.40 pp |
| Adversary win-rate delta | — | -30.40 pp |

- Adversary moment plays: **215** across the batch
- Player moment plays: **340** across the batch
- Moments of each polarity: single-person 462, two-person 93
- Moment targets: spirit-side figures 338, adversary-side figures 217

## Dead-ends and legality

| Measure | Baseline | Moments |
|---|---|---|
| Stuck outcomes | 0 | 0 |
| Turn-cap outcomes | 0 | 0 |
| Matches with a masked stall | 0 | 0 |
| Seeds with illegal transitions | 0 | 0 |

## Decision

The 1–2 strength range behaves within the design's arithmetic envelope. Tie inflation is modest: the face-off tie rate rises 32.56% → 33.35% (+0.8 pp) and exact ties rise 1,878 → 2,263, while the mean margin narrows 1.33 → 1.20 — `+N` moments do cluster totals nearer equal values, but not enough to need tie mitigation. The attrition/attenuation interaction is clean: removals rise 12,160 → 13,249 (+9%) with attrition damage and attenuation budget essentially flat (1.63 → 1.57 and 3.40 → 3.20), so moment-modified totals flow through the existing arithmetic. For `−N` reductions, 48 were played and 21 removed a figure (43.8% removal rate), and a reduced adversary figure concedes ~0.28 VP less when it loses (1.33 vs 1.62) — the VP deflation the design predicts. The clear imbalance is **adversary fairness**: with both sides playing moments the reference player's win rate rises 56.0% → 86.4% (+30.4 pp) and the adversary's falls 44.0% → 13.6%, driven by the player out-playing the adversary on moments (340 vs 215 fires). Recommendation: the 1–2 values and the one-moment cap are balanced as measured (no value tweak, cap change or tie mitigation needed), but **do not ship as-is on fairness** — open a follow-up to re-tune the adversary moment policy (and review the reference player's moment aggressiveness) for win symmetry. All follow-ups are separate work items; this report changes no rule.

MEASUREMENT-ONLY: this report changes no rule. Any recommended follow-up (tie mitigation, value tweak, cap enforcement) is a separate work item.
