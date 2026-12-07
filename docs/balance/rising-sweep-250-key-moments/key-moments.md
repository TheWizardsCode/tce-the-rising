# Key-moments 1–2 strength-range balance sweep

Generated 2026-12-07T20:23:01.264Z from base commit `cdcce29e` by `scripts/rising-moments-sweep.ts`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Mechanic measured: **progressiveFaceOff** (build-resolved)
- Player policy: **strategic** (the reference opponent)
- Baseline arm: figure-only decks; reference player without moments (re-run on the same seeds and tree as the baseline-drift mitigation)
- Moments arm: composed figure+moment decks both sides; shipped adversary moment rung + gated reference player moment rung (win-first)
- Strength range: **1-2**; per-figure cap: **1**
- Moments decks: **12** player cards + **12** adversary cards
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff npx vite-node --script scripts/rising-moments-sweep.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --retire-advantage-threshold 0 --write docs/balance/rising-sweep-250-key-moments`
- Retire-advantage gate: **pinned** (`retireAdvantageThreshold: 0`) — the reproduction pin for the committed pre-gate payload

The baseline arm is re-run on the same seeds and tree as the moments arm, so the before/after comparison is like-for-like on this tree (the item's baseline-drift mitigation); it is not the historical committed clock-era baseline, whose mechanic has since changed.

## 1. Tie / mutual-destruction interaction

| Measure | Baseline | Moments |
|---|---|---|
| Face-offs resolved | 7682 | 9020 |
| Tie (mutual destruction) face-offs | 1986 | 2231 |
| Tie rate | 25.9% | 24.7% |
| Mean player total | 2.8737 | 2.5918 |
| Mean adversary total | 2.3485 | 2.18 |
| Mean |total margin| | 1.5542 | 1.3213 |
| Tie-rate delta | — | -1.12 pp |

Margin histogram — how often a face-off lands on an exact tie (bucket 0) or one / two / three-plus points apart. A `+N` cluster on equal values shows up as a fatter zero bucket in the moments arm.

| |margin| bucket | Baseline | Moments |
|---|---|---|
| 0 (exact tie) | 1986 | 2231 |
| 1 | 3167 | 3881 |
| 2 | 1363 | 1790 |
| 3+ | 1166 | 1118 |

## 2. Attrition and attenuation interaction

A won face-off pays attrition damage equal to the losing stack's summed base strength, and the loser absorbs loser attenuation up to the winning stack's summed base strength — both read the moment-inclusive base strength.

| Measure | Baseline | Moments |
|---|---|---|
| Genuine wins | 5696 | 6789 |
| Mean attrition damage (losing base strength) | 1.6935 | 1.6019 |
| Mean attenuation budget (winning base strength) | 3.2116 | 2.9847 |
| Cards removed (face-off aftermath) | 12954 | 14135 |
| Mean removals per face-off | 1.6863 | 1.5671 |
| Removals — player figures | 6648 | 6958 |
| Removals — adversary figures | 5898 | 6806 |
| Mean attrition-damage delta | — | -0.0916 |
| Mean attenuation-budget delta | — | -0.2269 |

## 3. VP inflation and removal rate for `−N` reductions

| Measure | Baseline | Moments |
|---|---|---|
| `−N` reduction plays (both sides) | 0 | 41 |
| `−N` reductions that removed a figure | 0 | 20 |
| `−N` removal rate | 0.0% | 48.8% |
| Adversary figures reduced by a player `−N` and later lost | 0 | 2 |
| Avg VP conceded — reduced adversary figure | 0 | 1.5 |
| Avg VP conceded — unreduced adversary figure | 1.4985 | 1.4751 |

A `−N` reduction lowers the VP an adversary figure concedes when it later loses (it fights, and scores its loss, at the reduced base strength), and a reduction that reaches zero removes the figure from the board without a face-off.

## 4. Adversary fairness under the moment-aware judgement

| Measure | Baseline | Moments |
|---|---|---|
| Player win rate | 56.8% | 85.6% |
| Adversary win rate | 43.2% | 14.4% |
| Match-level ties | 17 | 8 |
| Average player VP | 17.688 | 23.124 |
| Average adversary VP | 15.524 | 14.388 |
| VP spread (player − adversary) | 2.164 | 8.736 |
| Player win-rate delta | — | +28.80 pp |
| Adversary win-rate delta | — | -28.80 pp |

- Adversary moment plays: **205** across the batch
- Player moment plays: **371** across the batch
- Moments of each polarity: single-person 490, two-person 86
- Moment targets (both sides): spirit-side figures 368, adversary-side figures 208

### Adversary moment use — the policy's own play counts and targets

Each side's moments are recorded separately, so the counts below are what the **adversary's** own policy chose — not a both-sides aggregate.

| Measure | Adversary | Reference player |
|---|---|---|
| Moment plays | 205 | 371 |
| — targeting spirit-side figures | 19 | 349 |
| — targeting adversary-side figures | 186 | 22 |
| Single-person plays | 178 | 312 |
| Two-person plays | 27 | 59 |
| Distinct target figures | 14 | 14 |
| Distinct moment cards played | 12 | 12 |

- Adversary target figures (most-played first): `king-john` ×38, `robert-devereux-essex` ×38, `william-iii` ×29, `father-john-murphy` ×17, `oliver-cromwell` ×17, `lord-clanricarde` ×15, `charles-blount-mountjoy` ×12, `sir-robert-peel` ×10, `arthur-balfour` ×8, `charles-trevelyan` ×7, `edward-carson` ×4, `gerard-lake` ×4, … and 2 more
- Adversary moment cards played: `moment-essex-campaign` ×38, `moment-king-john-1210` ×38, `moment-william-boyne` ×29, `moment-lake-vinegar-hill` ×21, `moment-cromwell-drogheda` ×17, `moment-clanricarde-estates` ×15, `moment-mountjoy-kinsale` ×12, `moment-peel-emancipation` ×10, `moment-balfour-congested-districts` ×8, `moment-trevelyan-relief` ×7, `moment-murphy-lockout` ×6, `moment-carson-covenant` ×4
- Reference-player target figures (most-played first): `grace-omalley` ×69, `hugh-oneill` ×55, `wolfe-tone` ×47, `owen-roe-oneill` ×42, `richard-de-clare-strongbow` ×36, `ruaidri-ua-conchobair` ×24, `daniel-oconnell` ×18, `jonathan-swift` ×15, `henry-ii` ×14, `rory-odonnell` ×14, `charles-stewart-parnell` ×13, `john-devoy` ×8, … and 2 more
- Reference-player moment cards played: `moment-grace-omalley-greenwich` ×69, `moment-oneill-yellow-ford` ×55, `moment-tone-united-irishmen` ×47, `moment-owen-roe-benburb` ×42, `moment-ruaidri-submission` ×38, `moment-strongbow-waterford` ×36, `moment-parnell-kilmainham` ×21, `moment-oconnell-emancipation` ×18, `moment-swift-drapiers-letters` ×15, `moment-rory-odonnell-flight-of-earls` ×14, `moment-devoy-catalpa` ×8, `moment-pearse-proclamation` ×8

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
