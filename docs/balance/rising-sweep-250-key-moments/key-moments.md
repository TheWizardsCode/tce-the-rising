# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-28T12:12:58.848Z from base commit `c2ade411` by `scripts/rising-moments-sweep.ts`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved)
- Player policy: **strategic** (the reference opponent)
- Baseline arm: figure-only decks; reference player without moments (re-run on the same seeds and tree as the baseline-drift mitigation)
- Moments arm: composed figure+moment decks both sides; shipped adversary moment rung + gated reference player moment rung (win-first)
- Strength range: **1-2**; per-figure cap: **1**
- Moments decks: **12** player cards + **12** adversary cards
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --retire-advantage-threshold 0 --one-ply --write docs/balance/rising-sweep-250-key-moments`
- Retire-advantage gate: **pinned** (`retireAdvantageThreshold: 0`) — the reproduction pin for the committed pre-gate payload

The baseline arm is re-run on the same seeds and tree as the moments arm, so the before/after comparison is like-for-like on this tree (the item's baseline-drift mitigation); it is not the historical committed clock-era baseline, whose mechanic has since changed.

## 1. Tie / mutual-destruction interaction

| Measure | Baseline | Moments |
|---|---|---|
| Face-offs resolved | 7748 | 8629 |
| Tie (mutual destruction) face-offs | 1868 | 1852 |
| Tie rate | 24.1% | 21.5% |
| Mean player total | 2.9486 | 2.9323 |
| Mean adversary total | 2.3467 | 2.251 |
| Mean |total margin| | 1.6427 | 1.5843 |
| Tie-rate delta | — | -2.65 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1868 | 1852 |
| 1 | 3183 | 3514 |
| 2 | 1420 | 1733 |
| 3+ | 1277 | 1530 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5880 | 6777 |
| Mean attrition damage (losing base strength) | 1.7037 | 1.6934 |
| Mean attenuation budget (winning base strength) | 3.2451 | 3.3205 |
| Cards removed (face-off aftermath) | 12976 | 13297 |
| Mean removals per face-off | 1.6748 | 1.541 |
| Removals — player figures | 6624 | 6343 |
| Removals — adversary figures | 5947 | 6586 |
| Mean attrition-damage delta | — | -0.0103 |
| Mean attenuation-budget delta | — | +0.0754 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 0 |
| `−N` reductions that removed a figure | 0 | 0 |
| `−N` removal rate | 0.0% | 0.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 0 |
| Avg VP conceded — reduced adversary figure | 0 | 0 |
| Avg VP conceded — unreduced adversary figure | 1.4569 | 1.5952 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 55.2% | 83.6% |
| Adversary win rate | 44.8% | 16.4% |
| Match-level ties | 15 | 7 |
| Average player VP | 17.844 | 26.32 |
| Average adversary VP | 16.392 | 14.064 |
| VP spread (player − adversary) | 1.452 | 12.256 |
| Player win-rate delta | — | +28.40 pp |
| Adversary win-rate delta | — | -28.40 pp |

- Adversary moment plays: **149** across the batch
- Player moment plays: **442** across the batch
- Moments of each polarity: single-person 552, two-person 39
- Moment targets (both sides): spirit-side figures 442, adversary-side figures 149

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 149 | 442 |
| — targeting spirit-side figures | 0 | 442 |
| — targeting adversary-side figures | 149 | 0 |
| Single-person plays | 140 | 412 |
| Two-person plays | 9 | 30 |
| Distinct target figures | 11 | 40 |
| Distinct moment cards played | 11 | 12 |

- Adversary target figures (most-played first): `king-john` ×27, `robert-devereux-essex` ×26, `william-iii` ×26, `oliver-cromwell` ×22, `sir-robert-peel` ×10, `gerard-lake` ×9, `lord-clanricarde` ×8, `charles-trevelyan` ×7, `edward-carson` ×6, `arthur-balfour` ×5, `charles-blount-mountjoy` ×3
- Adversary moment cards played: `moment-king-john-1210` ×27, `moment-essex-campaign` ×26, `moment-william-boyne` ×26, `moment-cromwell-drogheda` ×22, `moment-peel-emancipation` ×10, `moment-lake-vinegar-hill` ×9, `moment-clanricarde-estates` ×8, `moment-trevelyan-relief` ×7, `moment-carson-covenant` ×6, `moment-balfour-congested-districts` ×5, `moment-mountjoy-kinsale` ×3
- Reference-player target figures (most-played first): `grace-omalley` ×40, `diarmait-mac-murchada` ×38, `hugh-roe-odonnell` ×38, `richard-de-clare-strongbow` ×37, `john-de-courcy` ×35, `hugh-oneill` ×32, `owen-roe-oneill` ×19, `aoife-mac-murrough` ×17, `felim-oneill-kinard` ×14, `fiach-mchugh-obyrne` ×14, `rory-odonnell` ×14, `turlough-ocarolan` ×14, … and 28 more
- Reference-player moment cards played: `moment-oneill-yellow-ford` ×108, `moment-strongbow-waterford` ×104, `moment-tone-united-irishmen` ×45, `moment-grace-omalley-greenwich` ×37, `moment-ruaidri-submission` ×28, `moment-swift-drapiers-letters` ×28, `moment-owen-roe-benburb` ×27, `moment-devoy-catalpa` ×26, `moment-rory-odonnell-flight-of-earls` ×19, `moment-oconnell-emancipation` ×14, `moment-pearse-proclamation` ×4, `moment-parnell-kilmainham` ×2

The target split shows **where** each side spent its moments: a single-person card buffs the player's own side, while a two-person card played on the opponent's figure carries the `−N` reduction (the adversary's mirrored polarity works the same way in reverse). A win-rate shift that comes with this moment play is the policy distortion the design warns about.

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
