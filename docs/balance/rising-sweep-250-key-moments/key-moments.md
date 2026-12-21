# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-20T21:40:06.040Z from base commit `f0f1966b` by `scripts/rising-moments-sweep.ts`.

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
| Face-offs resolved | 7748 | 9047 |
| Tie (mutual destruction) face-offs | 1868 | 2123 |
| Tie rate | 24.1% | 23.5% |
| Mean player total | 2.9486 | 2.6172 |
| Mean adversary total | 2.3467 | 2.1713 |
| Mean |total margin| | 1.6427 | 1.3658 |
| Tie-rate delta | — | -0.64 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1868 | 2123 |
| 1 | 3183 | 3964 |
| 2 | 1420 | 1777 |
| 3+ | 1277 | 1183 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5880 | 6924 |
| Mean attrition damage (losing base strength) | 1.7037 | 1.5953 |
| Mean attenuation budget (winning base strength) | 3.2451 | 2.9851 |
| Cards removed (face-off aftermath) | 12976 | 14052 |
| Mean removals per face-off | 1.6748 | 1.5532 |
| Removals — player figures | 6624 | 6927 |
| Removals — adversary figures | 5947 | 6773 |
| Mean attrition-damage delta | — | -0.1084 |
| Mean attenuation-budget delta | — | -0.26 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 57 |
| `−N` reductions that removed a figure | 0 | 27 |
| `−N` removal rate | 0.0% | 47.4% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 2 |
| Avg VP conceded — reduced adversary figure | 0 | 1.5 |
| Avg VP conceded — unreduced adversary figure | 1.4569 | 1.4595 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 55.2% | 86.4% |
| Adversary win rate | 44.8% | 13.6% |
| Match-level ties | 15 | 11 |
| Average player VP | 17.844 | 23.364 |
| Average adversary VP | 16.392 | 14.772 |
| VP spread (player − adversary) | 1.452 | 8.592 |
| Player win-rate delta | — | +31.20 pp |
| Adversary win-rate delta | — | -31.20 pp |

- Adversary moment plays: **221** across the batch
- Player moment plays: **331** across the batch
- Moments of each polarity: single-person 458, two-person 94
- Moment targets (both sides): spirit-side figures 330, adversary-side figures 222

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 221 | 331 |
| — targeting spirit-side figures | 28 | 302 |
| — targeting adversary-side figures | 193 | 29 |
| Single-person plays | 178 | 280 |
| Two-person plays | 43 | 51 |
| Distinct target figures | 13 | 14 |
| Distinct moment cards played | 12 | 12 |

- Adversary target figures (most-played first): `king-john` ×32, `robert-devereux-essex` ×29, `father-john-murphy` ×28, `william-iii` ×28, `oliver-cromwell` ×26, `charles-trevelyan` ×15, `sir-robert-peel` ×14, `arthur-balfour` ×11, `lord-clanricarde` ×11, `william-martin-murphy` ×9, `charles-blount-mountjoy` ×7, `gerard-lake` ×6, … and 1 more
- Adversary moment cards played: `moment-lake-vinegar-hill` ×34, `moment-king-john-1210` ×32, `moment-essex-campaign` ×29, `moment-william-boyne` ×28, `moment-cromwell-drogheda` ×26, `moment-trevelyan-relief` ×15, `moment-peel-emancipation` ×14, `moment-balfour-congested-districts` ×11, `moment-clanricarde-estates` ×11, `moment-murphy-lockout` ×9, `moment-mountjoy-kinsale` ×7, `moment-carson-covenant` ×5
- Reference-player target figures (most-played first): `hugh-oneill` ×58, `grace-omalley` ×57, `richard-de-clare-strongbow` ×45, `wolfe-tone` ×31, `owen-roe-oneill` ×28, `henry-ii` ×22, `daniel-oconnell` ×17, `rory-odonnell` ×16, `jonathan-swift` ×15, `ruaidri-ua-conchobair` ×13, `john-devoy` ×10, `charles-stewart-parnell` ×9, … and 2 more
- Reference-player moment cards played: `moment-oneill-yellow-ford` ×58, `moment-grace-omalley-greenwich` ×57, `moment-strongbow-waterford` ×45, `moment-ruaidri-submission` ×35, `moment-tone-united-irishmen` ×31, `moment-owen-roe-benburb` ×28, `moment-oconnell-emancipation` ×17, `moment-parnell-kilmainham` ×16, `moment-rory-odonnell-flight-of-earls` ×16, `moment-swift-drapiers-letters` ×15, `moment-devoy-catalpa` ×10, `moment-pearse-proclamation` ×3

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
