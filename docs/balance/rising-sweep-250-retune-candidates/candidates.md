# Retune candidate frontier — 250-seed measurements (RISE-0MWCQ6L5500931A6)

The measurement-first search the producer authorised (Q1 = C: shipped adversary
**appetite first**, then reference-player **instrument** weights; Q3 = A: the
shipped game must improve). Every candidate row below was measured on the same
250 seeds (`rising-sweep-0` … `rising-sweep-249`), the same default ruleset
(`progressiveFaceOff`, attrition / support-sweep / timeline-victory /
loser-attenuation ON, no feature-flag toggle), and the same implementation base
`3ad0423` that the F3 "before" payloads were re-baselined from. No shipped
constant was edited: each candidate is a **driver override** and the payload
records its own candidate vector.

The corpus baseline (F3, `docs/balance/rising-sweep-250-retune-before/`):
**strategic 0.744 / 21.69 / 14.57 → spread 7.12**; **legacy-single 0.520 /
11.86 / 12.46 → spread 0.60**.

- Player policy: **legacy-single**
- Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --player-policy legacy-single --trigger-companion --write docs/balance/rising-sweep-250-retune-candidates`

> The archive collects candidate rows for **both** reference players (each row
> subdirectory carries its own `--player-policy`); the corpus label above is the
> archive-level measuring-opponent default the sweep-corpus guard requires.

Envelope: win rate **≥ 0.38** and VP spread **≤ 1.9** for both policies
(producer ruling A, RISE-0MVZEOVQG0075XSU; floor Q2 = A, 0.38).

> This sweep was measured with the **legacy-single** reference player — the constructive pre-seam opponent that never stacked contest cards. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy legacy-single --seeds <count> --write docs/balance/<directory>`.

## Verdict

**No candidate inside the authorised levers reaches spread ≤ 1.9 with both win
rates ≥ 0.38.** The observed frontier is:

- best raw spread on the appetite lever alone: **3.87** (`dst=1`) — but the
  non-stacking player collapses to **0.092** (the exact `dst=1` precedent from
  `rising-sweep-250-label-decision.md`);
- best spread with the legacy floor intact: **5.96** (`player denial=1`) —
  still 3.1× the ceiling;
- best appetite-enabled combined row: **5.29** (`denial-enemy 3` + `denial=1`)
  — legacy below floor (0.304).

Per the item's escalation path (and the parent's constraints), this is a
**producer ceiling re-baseline decision**, not a silent scope widening: the
frontier evidence is presented for a decision on the 1.9 ceiling (precedent
RISE-0MW3GUBZA009EKRE). F5 (ship the chosen lever) is not actionable until the
producer rules — there is no shipped value inside the authorised levers that
meets the envelope.

## Why the ceiling is unreachable on this configuration (measured, not asserted)

- **The appetite lever fires but does not transfer VP.** Deep-contest placements
  rise from **317** (base) to **461–483** (`denial-enemy 2.5/3`) and **871**
  (`dst=1`), and the strategic win rate stays 0.71–0.79 — the adversary contests
  far more, but the strategic player still converts the decisive face-offs, so
  adversary VP rises only ~1.5–3.2 per match. 20-seed screens looked far more
  promising (spreads of 2.8–4.5); at 250 seeds the appetite alone barely moves
  the spread (7.11 ± 0.2 vs 7.12 base) while **eroding the non-stacking floor**.
- **The appetite protects legacy only when it is too weak to matter.**
  `denial-enemy 1.5` keeps legacy at 0.46 / 1.16 but leaves the strategic spread
  at ~6–7; `denial-enemy ≥ 2.5` drops legacy below 0.38. `dst=1` collapses it to
  0.092 (identical to the calibration-ruleset precedent).
- **The instrument family is weak and non-monotonic.** Only
  `player denial=1` narrows the spread (5.96); pushing other weights
  (`vpSwing 0.5`, `claim 0.5`, `hold 0.5`, combinations, `denial ≥ 1.5`) makes
  it *wider* (6.58–7.00) while win rate stays ≈ 0.73. This matches the committed
  weight-sensitivity evidence (instrument win rates 78.4–85.6 % across all
  folds).
- Appetite + instrument stack partly: `denial-enemy 2.5/3` + `denial=1` gives
  **5.32/5.29** (the best numbers in the search) — but both breach the legacy
  floor, and the gap to 1.9 remains ≈ 3.4.

## Candidate rows (250 seeds)

| row | candidate vector (driver override) | strat win | strat pVP / aVP | strat spread | leg win | leg spread | verdict |
|---|---|---|---|---|---|---|---|
| base | — (F3 before payload) | 0.744 | 21.69 / 14.57 | **7.12** | 0.520 | 0.60 | reference |
| `dst1` | `--deep-stack-threshold 1` | 0.608 | 21.62 / 17.75 | **3.87** | 0.092 | 10.80 | **reject** — legacy collapses to 0.092 (< 0.38), the exact `dst=1` precedent |
| `denEnemy25` | `--denial-enemy-stack-weight 2.5` | 0.780 | 20.12 / 13.01 | 7.11 | 0.308 | 2.55 | **reject** — legacy 0.308 < 0.38; spread unmoved (7.11 ≈ 7.12) |
| `denEnemy3` | `--denial-enemy-stack-weight 3` | 0.788 | 19.98 / 13.12 | 6.86 | 0.304 | 2.83 | **reject** — legacy below floor; appetite saturated |
| `denEnemy25_pDenial1` | `--denial-enemy-stack-weight 2.5 --player-weight denial=1` | 0.712 | 18.70 / 13.38 | 5.32 | 0.308¹ | 2.55¹ | **reject** — legacy below floor (shared adversary with `denEnemy25`) |
| `denEnemy3_pDenial1` | `--denial-enemy-stack-weight 3 --player-weight denial=1` | 0.716 | 18.68 / 13.39 | **5.29** | 0.304¹ | 2.83¹ | **reject** — best spread in the search, but legacy below floor (shared with `denEnemy3`) |
| `pDenial1` | `--player-weight denial=1` | 0.740 | 20.34 / 14.38 | **5.96** | 0.520² | 0.60² | **reject** — best legacy-safe spread, still 3.1× the ceiling |
| `pDenial15_claim05_vp05` | `--player-weight denial=1.5 --player-weight claim=0.5 --player-weight vpSwing=0.5` | 0.740 | 20.60 / 14.02 | 6.58 | 0.520² | 0.60² | **reject** — wider than `denial=1` alone (instrument non-monotonic) |
| `pDenial2_vp025_hold05` | `--player-weight denial=2 --player-weight vpSwing=0.25 --player-weight hold=0.5` | 0.732 | 20.94 / 13.94 | 7.00 | 0.520² | 0.60² | **reject** — no gain; weaker than `denial=1` alone |
| `denEnemy15_pDenial15_vp05` | `--denial-enemy-stack-weight 1.5 --player-weight denial=1.5 --player-weight vpSwing=0.5` | 0.724 | 19.57 / 13.50 | 6.07 | 0.460 | 1.16 | **reject** — closest appetite+instrument row keeping legacy inside the envelope, still 6.07 > 1.9 |

¹ legacy reading shared with the identical-adversary row (`denialEnemyStackWeight`
unchanged between the pair; `--player-weight` does not reach the legacy policy —
verified: the instrument rows' legacy twins reproduce base-legacy exactly).
² legacy reading on the base adversary (the instrument rows change only the
strategic player's weights).

Every row's payload (`.json` + `.md` twins, generated by
`scripts/rising-cadence-report.ts`) is committed under
`docs/balance/rising-sweep-250-retune-candidates/<row>/`; each records its
candidate vector and base commit `3ad0423`. Reproduce any row with the
reproduce command in the description plus the driver override shown, e.g.:

```bash
VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff \
VITE_RISING_FACE_OFF_ATTRITION=true VITE_RISING_FACE_OFF_LOSER_ATTENUATION=true \
VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true \
  npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 \
  --seed-prefix rising-sweep --player-policy strategic --trigger-companion \
  --denial-enemy-stack-weight 3 --player-weight denial=1 \
  --write docs/balance/rising-sweep-250-retune-candidates/denEnemy3_pDenial1/strategic
```

## Screens (2×20 seeds, labelled as screens — never candidate rows)

Cheap direction-finding runs on 20 seeds (strategic spread, strategic-only unless
noted; the 20-seed baseline read 10.35 vs the true 250-seed 7.12, so these were
used for direction only):

| screen (20 seeds) | vector | strategic sprd | note |
|---|---|---|---|
| `s-dst1` | `--deep-stack-threshold 1` | 3.0 | legacy 0.0 / 12.35 — flagged for 250-seed confirmation (confirmed: 0.092) |
| `s-denialNet2` | `--denial-threshold 2` | 7.6 | inert vs base |
| `s-denialEnemy2` | `--denial-enemy-stack-weight 2` | 4.5 | legacy 0.55 / 0.1 — promising, confirmed at 250 (7.11, legacy 0.308) |
| `s-denialSupp2` | `--denial-support-weight 2` | 9.35 | inert |
| `s-denialCost05` | `--denial-commit-cost-weight 0.5` | 9.0 | inert |
| `s-followUp15` / `s-followUp05` | `--follow-up-certainty 1.5 / 0.5` | 10.35 / 10.35 | byte-identical to base — follow-up certainty has no measurable effect in this ruleset |
| `s-slot0w5` | `--slot-zero-weight 5` | 9.9 | inert |
| `s-dst1_slot5` | `--deep-stack-threshold 1 --slot-zero-weight 5` | 3.0 | legacy collapsed (same as `s-dst1`) |
| `s-denEnemy25/35` | `--denial-enemy-stack-weight 2.5 / 3.5` | 3.95 / 2.8 | 250-seed confirmation diverged (7.11 / legacy 0.30–0.31) |
| `s-denEnemy2_slot5` / `s-denEnemy3_slot5` | denial-enemy + `--slot-zero-weight 5` | 4.4 / 2.75 | no synergy from slot-0 |
| `s-denEnemy25_net2` / `s-denEnemy4_net3` | denial-enemy + `--denial-threshold 2/3` | 3.6 / 3.6 | threshold adds nothing |
| `s-denEnemy2_net3` / `s-denEnemy2_cost05` | `--denial-enemy-stack-weight 2` + threshold 3 / commit-cost 0.5 | 3.95 / 3.95 | identical output — threshold/commit-cost inert |
| `s-p_vpSwing05` / `s-p_claim05` / `s-p_hold05` / `s-p_tempo025` | player weights ×0.5/0.25 | 11.0 / 10.4 / 11.6 / 10.35 | instrument single-weight folds do not narrow |
| `s-p_denial1` | `--player-weight denial=1` | 8.1 | the only instrument direction that narrows (confirmed 5.96 at 250) |
| `s-p_vpSwing05_denEnemy25` | `vpSwing=0.5` + `denial-enemy 2.5` | 4.95 | worse than either alone at 250 scale |

## Evidence for Q3 = A (the appetite demonstrably fires)

Deep-contest placements on the same 250 seeds: **317** (base) → **461–483**
(`denial-enemy 2.5/3`), **871** (`dst=1`); denial-rung fires **22** (base) →
**1314** (`denial-enemy 3`); stacking rate 6.7 → 8.9 %. The shipped appetite is
not dormant — it contests roughly 50 % more deep stacks and fires ~60× the
rung denials — but the strategic reference player converts the decisive
face-offs regardless (win rate 0.71–0.79), so the extra contest transfers only
~1.5–3.2 VP per match to the adversary. The instrument (`denial=1`) is what
actually moves the spread (7.12 → 5.96), and even then only by ~1.2.

## Residual gap and escalation

- Closest envelope-qualified spread measured: **5.96** (instrument-only,
  legacy-safe) and **5.29** (combined, legacy-breaching). The gap to the 1.9
  ceiling is a factor of **2.8–3.1**, i.e. roughly 4 VP per match of additional
  adversary swing — the appetite levers transfer at most ~1.5–3.2 VP/match and
  saturate before the legacy floor breaks.
- Escalation record: **no candidate inside the authorised levers** (shipped
  adversary appetite `deepStackThreshold` / `DENIAL_*` /
  `FOLLOW_UP_HELD_CERTAINTY` / slot-0 contest weight; reference-player instrument
  weights) **meets spread ≤ 1.9 with both win rates ≥ 0.38** on the 250-seed
  default-ruleset batch. Decision requested: ceiling re-baseline, or an
  authorised-lever widening (a deck-neutral rules lever remains **not
  authorised** per D1). Precedent: RISE-0MW3GUBZA009EKRE.
