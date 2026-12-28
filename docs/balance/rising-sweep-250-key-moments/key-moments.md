# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-28T17:02:52.601Z from base commit `7dbe8605` by `scripts/rising-moments-sweep.ts`.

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
| Face-offs resolved | 7748 | 8546 |
| Tie (mutual destruction) face-offs | 1868 | 1934 |
| Tie rate | 24.1% | 22.6% |
| Mean player total | 2.9486 | 2.873 |
| Mean adversary total | 2.3467 | 2.1905 |
| Mean |total margin| | 1.6427 | 1.5501 |
| Tie-rate delta | — | -1.48 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1868 | 1934 |
| 1 | 3183 | 3500 |
| 2 | 1420 | 1680 |
| 3+ | 1277 | 1432 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5880 | 6612 |
| Mean attrition damage (losing base strength) | 1.7037 | 1.6488 |
| Mean attenuation budget (winning base strength) | 3.2451 | 3.2716 |
| Cards removed (face-off aftermath) | 12976 | 13240 |
| Mean removals per face-off | 1.6748 | 1.5493 |
| Removals — player figures | 6624 | 6354 |
| Removals — adversary figures | 5947 | 6567 |
| Mean attrition-damage delta | — | -0.0549 |
| Mean attenuation-budget delta | — | +0.0265 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 0 |
| `−N` reductions that removed a figure | 0 | 0 |
| `−N` removal rate | 0.0% | 0.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 0 |
| Avg VP conceded — reduced adversary figure | 0 | 0 |
| Avg VP conceded — unreduced adversary figure | 1.4569 | 1.5438 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 55.2% | 88.0% |
| Adversary win rate | 44.8% | 12.0% |
| Match-level ties | 15 | 7 |
| Average player VP | 17.844 | 24.972 |
| Average adversary VP | 16.392 | 13.404 |
| VP spread (player − adversary) | 1.452 | 11.568 |
| Player win-rate delta | — | +32.80 pp |
| Adversary win-rate delta | — | -32.80 pp |

- Adversary moment plays: **148** across the batch
- Player moment plays: **621** across the batch
- Moments of each polarity: single-person 699, two-person 70
- Moment targets (both sides): spirit-side figures 621, adversary-side figures 148

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 148 | 621 |
| — targeting spirit-side figures | 0 | 621 |
| — targeting adversary-side figures | 148 | 0 |
| Single-person plays | 139 | 560 |
| Two-person plays | 9 | 61 |
| Distinct target figures | 12 | 46 |
| Distinct moment cards played | 12 | 12 |

- Adversary target figures (most-played first): `king-john` ×30, `william-iii` ×28, `robert-devereux-essex` ×24, `oliver-cromwell` ×21, `arthur-balfour` ×8, `gerard-lake` ×8, `sir-robert-peel` ×7, `lord-clanricarde` ×6, `charles-blount-mountjoy` ×5, `charles-trevelyan` ×5, `edward-carson` ×5, `william-martin-murphy` ×1
- Adversary moment cards played: `moment-king-john-1210` ×30, `moment-william-boyne` ×28, `moment-essex-campaign` ×24, `moment-cromwell-drogheda` ×21, `moment-balfour-congested-districts` ×8, `moment-lake-vinegar-hill` ×8, `moment-peel-emancipation` ×7, `moment-clanricarde-estates` ×6, `moment-carson-covenant` ×5, `moment-mountjoy-kinsale` ×5, `moment-trevelyan-relief` ×5, `moment-murphy-lockout` ×1
- Reference-player target figures (most-played first): `richard-de-clare-strongbow` ×49, `diarmait-mac-murchada` ×47, `grace-omalley` ×46, `hugh-roe-odonnell` ×44, `hugh-oneill` ×40, `john-de-courcy` ×36, `owen-roe-oneill` ×36, `felim-oneill-kinard` ×31, `turlough-ocarolan` ×25, `asenath-nicholson` ×21, `brian-merriman` ×20, `fiach-mchugh-obyrne` ×20, … and 34 more
- Reference-player moment cards played: `moment-strongbow-waterford` ×114, `moment-oneill-yellow-ford` ×105, `moment-grace-omalley-greenwich` ×65, `moment-tone-united-irishmen` ×60, `moment-owen-roe-benburb` ×59, `moment-swift-drapiers-letters` ×47, `moment-ruaidri-submission` ×40, `moment-devoy-catalpa` ×35, `moment-oconnell-emancipation` ×31, `moment-rory-odonnell-flight-of-earls` ×26, `moment-parnell-kilmainham` ×21, `moment-pearse-proclamation` ×18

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
