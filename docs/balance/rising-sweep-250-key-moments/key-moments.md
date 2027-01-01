# Key-moments 1–2 strength-range balance sweep

Generated 2027-01-01T18:56:02.030Z from base commit `7ca07cfa` by `scripts/rising-moments-sweep.ts`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved)
- Player policy: **strategic** (the reference opponent)
- Baseline arm: figure-only decks; reference player without moments (re-run on the same seeds and tree as the baseline-drift mitigation)
- Moments arm: composed figure+moment decks both sides; shipped adversary moment rung + gated reference player moment rung (win-first)
- Strength range: **1-2**; per-figure cap: **1**
- Moments decks: **13** player cards + **11** adversary cards
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --retire-advantage-threshold 0 --one-ply --write docs/balance/rising-sweep-250-key-moments`
- Retire-advantage gate: **pinned** (`retireAdvantageThreshold: 0`) — the reproduction pin for the committed pre-gate payload

The baseline arm is re-run on the same seeds and tree as the moments arm, so the before/after comparison is like-for-like on this tree (the item's baseline-drift mitigation); it is not the historical committed clock-era baseline, whose mechanic has since changed.

## 1. Tie / mutual-destruction interaction

| Measure | Baseline | Moments |
|---|---|---|
| Face-offs resolved | 7678 | 8108 |
| Tie (mutual destruction) face-offs | 1914 | 1918 |
| Tie rate | 24.9% | 23.7% |
| Mean player total | 2.9361 | 2.7357 |
| Mean adversary total | 2.3715 | 2.2378 |
| Mean |total margin| | 1.6394 | 1.4619 |
| Tie-rate delta | — | -1.27 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1914 | 1918 |
| 1 | 3119 | 3388 |
| 2 | 1416 | 1576 |
| 3+ | 1229 | 1226 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5764 | 6190 |
| Mean attrition damage (losing base strength) | 1.6992 | 1.6405 |
| Mean attenuation budget (winning base strength) | 3.2196 | 3.1998 |
| Cards removed (face-off aftermath) | 12901 | 12614 |
| Mean removals per face-off | 1.6803 | 1.5557 |
| Removals — player figures | 6611 | 6211 |
| Removals — adversary figures | 5841 | 6101 |
| Mean attrition-damage delta | — | -0.0587 |
| Mean attenuation-budget delta | — | -0.0198 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 0 |
| `−N` reductions that removed a figure | 0 | 0 |
| `−N` removal rate | 0.0% | 0.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 0 |
| Avg VP conceded — reduced adversary figure | 0 | 0 |
| Avg VP conceded — unreduced adversary figure | 1.4559 | 1.5397 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 50.4% | 77.2% |
| Adversary win rate | 49.6% | 22.8% |
| Match-level ties | 11 | 7 |
| Average player VP | 17.028 | 21.808 |
| Average adversary VP | 16.228 | 14.296 |
| VP spread (player − adversary) | 0.8 | 7.512 |
| Player win-rate delta | — | +26.80 pp |
| Adversary win-rate delta | — | -26.80 pp |

- Adversary moment plays: **275** across the batch
- Player moment plays: **647** across the batch
- Moments of each polarity: single-person 834, two-person 84
- Moment targets (both sides): spirit-side figures 647, adversary-side figures 275

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 275 | 647 |
| — targeting spirit-side figures | 0 | 647 |
| — targeting adversary-side figures | 275 | 0 |
| Single-person plays | 256 | 578 |
| Two-person plays | 19 | 65 |
| Distinct target figures | 15 | 47 |
| Distinct moment cards played | 11 | 13 |

- Adversary target figures (most-played first): `moment-cromwell-drogheda` ×55, `moment-mountjoy-kinsale` ×43, `king-john` ×32, `moment-carson-covenant` ×25, `robert-devereux-essex` ×25, `oliver-cromwell` ×24, `william-iii` ×18, `arthur-balfour` ×11, `moment-murphy-lockout` ×11, `charles-blount-mountjoy` ×9, `lord-clanricarde` ×8, `gerard-lake` ×7, … and 3 more
- Adversary moment cards played: `moment-cromwell-drogheda` ×79, `moment-mountjoy-kinsale` ×52, `moment-king-john-1210` ×32, `moment-carson-covenant` ×27, `moment-essex-campaign` ×25, `moment-william-boyne` ×18, `moment-murphy-lockout` ×12, `moment-balfour-congested-districts` ×11, `moment-clanricarde-estates` ×8, `moment-lake-vinegar-hill` ×7, `moment-trevelyan-relief` ×4
- Reference-player target figures (most-played first): `grace-omalley` ×45, `hugh-oneill` ×42, `diarmait-mac-murchada` ×40, `hugh-roe-odonnell` ×38, `richard-de-clare-strongbow` ×38, `owen-roe-oneill` ×36, `john-de-courcy` ×32, `felim-oneill-kinard` ×30, `asenath-nicholson` ×24, `eibhlin-dubh-ni-chonaill` ×23, `turlough-ocarolan` ×23, `aoife-mac-murrough` ×18, … and 35 more
- Reference-player moment cards played: `moment-strongbow-waterford` ×94, `moment-oneill-yellow-ford` ×93, `moment-tone-united-irishmen` ×77, `moment-owen-roe-benburb` ×66, `moment-grace-omalley-greenwich` ×63, `moment-oconnell-emancipation` ×48, `moment-devoy-catalpa` ×45, `moment-swift-drapiers-letters` ×43, `moment-ruaidri-submission` ×41, `moment-rory-odonnell-flight-of-earls` ×30, `moment-parnell-kilmainham` ×24, `moment-pearse-proclamation` ×19, … and 1 more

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
