# Key-moments 1–2 strength-range balance sweep

Generated 2027-01-01T17:58:48.164Z from base commit `8e3bb01e` by `scripts/rising-moments-sweep.ts`.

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
| Face-offs resolved | 7678 | 8438 |
| Tie (mutual destruction) face-offs | 1914 | 1948 |
| Tie rate | 24.9% | 23.1% |
| Mean player total | 2.9361 | 2.8337 |
| Mean adversary total | 2.3715 | 2.2629 |
| Mean |total margin| | 1.6394 | 1.5585 |
| Tie-rate delta | — | -1.84 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1914 | 1948 |
| 1 | 3119 | 3482 |
| 2 | 1416 | 1622 |
| 3+ | 1229 | 1386 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5764 | 6490 |
| Mean attrition damage (losing base strength) | 1.6992 | 1.6468 |
| Mean attenuation budget (winning base strength) | 3.2196 | 3.2827 |
| Cards removed (face-off aftermath) | 12901 | 13030 |
| Mean removals per face-off | 1.6803 | 1.5442 |
| Removals — player figures | 6611 | 6362 |
| Removals — adversary figures | 5841 | 6336 |
| Mean attrition-damage delta | — | -0.0524 |
| Mean attenuation-budget delta | — | +0.0631 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 0 |
| `−N` reductions that removed a figure | 0 | 0 |
| `−N` removal rate | 0.0% | 0.0% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 0 |
| Avg VP conceded — reduced adversary figure | 0 | 0 |
| Avg VP conceded — unreduced adversary figure | 1.4559 | 1.5428 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 50.4% | 79.2% |
| Adversary win rate | 49.6% | 20.8% |
| Match-level ties | 11 | 8 |
| Average player VP | 17.028 | 22.932 |
| Average adversary VP | 16.228 | 14.912 |
| VP spread (player − adversary) | 0.8 | 8.02 |
| Player win-rate delta | — | +28.80 pp |
| Adversary win-rate delta | — | -28.80 pp |

- Adversary moment plays: **266** across the batch
- Player moment plays: **586** across the batch
- Moments of each polarity: single-person 781, two-person 65
- Moment targets (both sides): spirit-side figures 586, adversary-side figures 266

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 266 | 586 |
| — targeting spirit-side figures | 0 | 586 |
| — targeting adversary-side figures | 266 | 0 |
| Single-person plays | 252 | 529 |
| Two-person plays | 14 | 51 |
| Distinct target figures | 14 | 46 |
| Distinct moment cards played | 11 | 13 |

- Adversary target figures (most-played first): `moment-cromwell-drogheda` ×48, `moment-mountjoy-kinsale` ×41, `king-john` ×32, `moment-carson-covenant` ×29, `oliver-cromwell` ×26, `robert-devereux-essex` ×24, `william-iii` ×18, `arthur-balfour` ×10, `lord-clanricarde` ×10, `moment-murphy-lockout` ×9, `charles-blount-mountjoy` ×6, `charles-trevelyan` ×6, … and 2 more
- Adversary moment cards played: `moment-cromwell-drogheda` ×74, `moment-mountjoy-kinsale` ×47, `moment-king-john-1210` ×32, `moment-carson-covenant` ×31, `moment-essex-campaign` ×24, `moment-william-boyne` ×18, `moment-balfour-congested-districts` ×10, `moment-clanricarde-estates` ×10, `moment-murphy-lockout` ×9, `moment-trevelyan-relief` ×6, `moment-lake-vinegar-hill` ×5
- Reference-player target figures (most-played first): `diarmait-mac-murchada` ×40, `hugh-oneill` ×40, `hugh-roe-odonnell` ×40, `grace-omalley` ×38, `richard-de-clare-strongbow` ×33, `john-de-courcy` ×31, `asenath-nicholson` ×27, `owen-roe-oneill` ×26, `brian-merriman` ×23, `felim-oneill-kinard` ×22, `turlough-ocarolan` ×20, `aoife-mac-murrough` ×19, … and 34 more
- Reference-player moment cards played: `moment-oneill-yellow-ford` ×93, `moment-strongbow-waterford` ×92, `moment-tone-united-irishmen` ×74, `moment-grace-omalley-greenwich` ×54, `moment-owen-roe-benburb` ×52, `moment-devoy-catalpa` ×41, `moment-oconnell-emancipation` ×40, `moment-swift-drapiers-letters` ×38, `moment-ruaidri-submission` ×35, `moment-rory-odonnell-flight-of-earls` ×24, `moment-pearse-proclamation` ×21, `moment-parnell-kilmainham` ×16, … and 1 more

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
