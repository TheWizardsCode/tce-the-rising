# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-29T05:12:48.406Z from base commit `2e0bb1e4` by `scripts/rising-moments-sweep.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-moments-sweep.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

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
| Face-offs resolved | 7678 | 8208 |
| Tie (mutual destruction) face-offs | 1914 | 1839 |
| Tie rate | 24.9% | 22.4% |
| Mean player total | 2.9361 | 2.8538 |
| Mean adversary total | 2.3715 | 2.2376 |
| Mean |total margin| | 1.6394 | 1.5424 |
| Tie-rate delta | — | -2.53 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1914 | 1839 |
| 1 | 3119 | 3378 |
| 2 | 1416 | 1628 |
| 3+ | 1229 | 1363 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5764 | 6369 |
| Mean attrition damage (losing base strength) | 1.6992 | 1.6675 |
| Mean attenuation budget (winning base strength) | 3.2196 | 3.2669 |
| Cards removed (face-off aftermath) | 12901 | 12753 |
| Mean removals per face-off | 1.6803 | 1.5537 |
| Removals — player figures | 6611 | 6191 |
| Removals — adversary figures | 5841 | 6232 |
| Mean attrition-damage delta | — | -0.0317 |
| Mean attenuation-budget delta | — | +0.0473 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 0 |
| `−N` reductions that removed a figure | 0 | 0 |
| `−N` removal rate | 0.0% | 0.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 0 |
| Avg VP conceded — reduced adversary figure | 0 | 0 |
| Avg VP conceded — unreduced adversary figure | 1.4559 | 1.5619 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 50.4% | 85.2% |
| Adversary win rate | 49.6% | 14.8% |
| Match-level ties | 11 | 9 |
| Average player VP | 17.028 | 23.716 |
| Average adversary VP | 16.228 | 13.608 |
| VP spread (player − adversary) | 0.8 | 10.108 |
| Player win-rate delta | — | +34.80 pp |
| Adversary win-rate delta | — | -34.80 pp |

- Adversary moment plays: **264** across the batch
- Player moment plays: **564** across the batch
- Moments of each polarity: single-person 757, two-person 71
- Moment targets (both sides): spirit-side figures 564, adversary-side figures 264

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 264 | 564 |
| — targeting spirit-side figures | 0 | 564 |
| — targeting adversary-side figures | 264 | 0 |
| Single-person plays | 251 | 506 |
| Two-person plays | 13 | 58 |
| Distinct target figures | 15 | 45 |
| Distinct moment cards played | 12 | 12 |

- Adversary target figures (most-played first): `moment-cromwell-drogheda` ×49, `moment-mountjoy-kinsale` ×44, `king-john` ×29, `moment-carson-covenant` ×27, `william-iii` ×26, `robert-devereux-essex` ×25, `oliver-cromwell` ×19, `arthur-balfour` ×9, `moment-murphy-lockout` ×9, `charles-trevelyan` ×7, `lord-clanricarde` ×6, `sir-robert-peel` ×5, … and 3 more
- Adversary moment cards played: `moment-cromwell-drogheda` ×68, `moment-mountjoy-kinsale` ×47, `moment-carson-covenant` ×29, `moment-king-john-1210` ×29, `moment-william-boyne` ×26, `moment-essex-campaign` ×25, `moment-balfour-congested-districts` ×9, `moment-murphy-lockout` ×9, `moment-trevelyan-relief` ×7, `moment-clanricarde-estates` ×6, `moment-peel-emancipation` ×5, `moment-lake-vinegar-hill` ×4
- Reference-player target figures (most-played first): `richard-de-clare-strongbow` ×48, `diarmait-mac-murchada` ×47, `grace-omalley` ×44, `hugh-roe-odonnell` ×41, `hugh-oneill` ×40, `john-de-courcy` ×33, `owen-roe-oneill` ×29, `felim-oneill-kinard` ×25, `turlough-ocarolan` ×23, `brian-merriman` ×17, `rory-odonnell` ×17, `asenath-nicholson` ×16, … and 33 more
- Reference-player moment cards played: `moment-strongbow-waterford` ×110, `moment-oneill-yellow-ford` ×103, `moment-tone-united-irishmen` ×60, `moment-grace-omalley-greenwich` ×59, `moment-owen-roe-benburb` ×48, `moment-ruaidri-submission` ×41, `moment-swift-drapiers-letters` ×39, `moment-oconnell-emancipation` ×34, `moment-devoy-catalpa` ×26, `moment-rory-odonnell-flight-of-earls` ×21, `moment-parnell-kilmainham` ×17, `moment-pearse-proclamation` ×6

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
