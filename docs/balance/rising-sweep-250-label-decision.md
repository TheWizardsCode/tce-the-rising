# Reference-player calibration: decision record and re-baselined VP-spread ceiling

> **Superseded verdict — the spread numbers here are pre-exchange history.**
> Under the symmetric damage-exchange ruleset (RISE-0MWKP0SOS003607R) the
> `progressiveFaceOff` strategic configuration measures **0.524 win rate / 1.40
> VP spread**, now **inside** the accepted envelope (≥ 0.38 / ≤ 1.9;
> RISE-0MWT9SM3M0003GC3 AC7). The residual `instantFaceOff` breach
> (**0.908 / 13.44**) is **resolved by retirement** (RISE-0MWZC2GPP0092ANH): the
> mechanic is no longer selectable, so the breach is closed rather than retuned
> — see [`instantFaceOff-retirement-decision.md`](./instantFaceOff-retirement-decision.md).
> The figures below
> (0.744 / 7.12 and 0.948 / 22.40) are the retired-arithmetic record and are
> annotated, not rewritten — see [`face-off-damage-exchange-decision.md`](./face-off-damage-exchange-decision.md).

Work items: **RISE-0MW3GUBZA009EKRE** (*Balance: close the progressiveFaceOff
envelope via reference-player calibration and adversary appetite*), producer
decision **path B**; the residual spread is tracked by
**Residual VP-spread breach (RISE-0MWAVDPYP009O77V)**.

This document records the tuning search, the chosen values, the 250-seed
evidence and the envelope verdict. It changes no rule and no card strength: the
only code change is the reference player's declared `hold` weight (a *measuring
instrument* for a plausible human, not a shipped rule), and the decks are
byte-identical (see *Attestation*). Figures are copied from the committed JSON
twins.

**Commits.** Baseline evidence base `69cebd9`; calibration commit `52eb249`
(`hold: 1 → 0.25`); calibrated sweep base `52eb249`. The shipped-ruleset
strategic baselines and weight-sensitivity grids were re-measured at `hold:
0.25` on top of these.

**Envelope verdict: BREACHED on the calibration ruleset (historically
re-baselined) — and the shipped configuration breaches the current ceiling
too.** The calibrated 250-seed `progressiveFaceOff` figure this record's tuning
search produced — win rate **0.552**, average VP spread **5.81** — was measured
on the **non-shipped calibration ruleset** (`VITE_RISING_FACE_OFF_ATTRITION=false`,
`VITE_RISING_FACE_OFF_LOSER_ATTENUATION=false`), chosen so the batch matched the
original 6.66 premise. That is a calibration-ruleset figure, *not* a shipped-game
one. On the **current configuration** (all default flags on, including the
immobility end and the whole-timeline wall end, Q2=A, from
RISE-0MW7V58ZP0058NMI, plus the face-off loser attenuation from
RISE-0MW7VGD1X0024R2X) the committed 250-seed sweeps record an
**7.12 strategic spread** (0.744 win rate, VP 21.69 / 14.57 at the base
`de13142` payload, re-recorded under the wall end and loser attenuation) and a
non-stacking spread of
**0.84**
(0.472 win rate, 15.73 / 16.57). The strategic spread **breaches the current
accepted 1.9 ceiling** (producer ruling A, RISE-0MVZEOVQG0075XSU); the legacy
spread is inside it. The required retune is carried by **RISE-0MWC9J1OD001CT26**
(producer directed a new rebalance item; no lever ships in this record-correction
slice), and the ≤ 6.0 re-baselined ceiling is **retired as a shipped-game
ceiling** — it survives only as this calibration batch's historical bar. The
committed payloads are authoritative if a later re-record moves the figures; the
breach verdict is what this record corrects.

## Decision

**Calibrate the reference player only; keep the shipped adversary appetite.**

- `tests/the-rising/risingMatchHarness.ts` — `DEFAULT_STRATEGIC_PLAYER_WEIGHTS.hold`
  changes **1 → 0.25**; every other weight is unchanged. All weights stay
  overridable per match through `HeadlessMatchOptions.playerWeights`.
- `src/TheRisingAdversary.ts` — **unchanged**: `DEEP_STACK_THRESHOLD` stays `2`,
  `DENIAL_NET_THRESHOLD` stays `4`, `DENIAL_*` / `FOLLOW_UP_*` stay at their
  shipped values. (The producer accepted `DENIAL_NET_THRESHOLD = 4` as-is, and
  path B preserves the shipped single-occupant refusal — RISE-0MW5L984S006HFXD.)
- `src/data/spirit-strengths.json`, `src/data/adversaries.json` — **unchanged**
  (byte-identical; the decks stay evenly matched, so the per-epoch `|Δ| ≤ 1`
  guard RISE-0MW9ATT2A008PH82 remains satisfiable and untouched).

### Why `hold`, and why 0.25

`hold` is the one term that prices a *forward-looking* read: "this stack cannot
be beaten by a single card, so it keeps its VP and support." A near-optimal
solver values it a full VP; a plausible human systematically **under-weights**
that anticipation. A quarter of the solver's value (0.25) models that blind spot
and is the minimal, single-term calibration. `hold` is zeroed under
`instantFaceOff`, so that mechanic's figures are unchanged by this decision.

### Why the ceiling is structural (the search)

The VP-spread target cannot be met by calibrating the reference player. At the
shipped `DEEP_STACK_THRESHOLD = 2` the adversary never contests a **single
occupant**, so the player's VP is sticky (≈ 13–14 on the attrition-off ruleset)
whatever its skill; denial-price strengthening saturates while still crushing a
non-stacking player. Reaching ≤ 1 needs `DEEP_STACK_THRESHOLD = 1`, which
contests single occupants too — inverting the shipped "single occupant keeps the
old refusal" semantic and collapsing a non-stacking player's win rate.

Candidate values searched (250 seeds, `progressiveFaceOff`; the calibration
batch uses attrition off, support sweep on, timeline-victory on, loser
attenuation off so it is comparable across rows):

| Configuration | Win rate | Player / Adv VP | VP spread | Non-stacking (legacy) win rate |
| --- | --- | --- | --- | --- |
| Baseline — `hold: 1`, `dst=2`, `denial=4` | 0.564 | 13.71 / 7.05 | **6.66** | 0.348 |
| Player calibration only — `hold: 0.25`, `dst=2` (**chosen**) | **0.552** | **12.88 / 7.07** | **5.81** | 0.348 |
| Denial-only — `dst=2`, `denialEnemyStackWeight ≥ 6` | 0.556 | 10.6 / 7.7 | 2.89 | 0.224 |
| `dst=1` + `hold: 0.25` | 0.480 | 9.23 / 8.70 | 0.53 | 0.092 |
| `dst=1` + `hold: 0.25` + `denialCommitCostWeight=0.5` | 0.468 | — | 0.06 | ~0.09 |

The chosen row meets the win-rate envelope and materially narrows the spread
(6.66 → 5.81) with the shipped adversary intact. The `dst=1` rows reach ≤ 1 but
only by making the adversary dominate a non-stacking player (0.348 → 0.092) and
reversing a deliberately-pinned shipped AI semantic — which producer path B
declined.

## Re-baselined VP-spread ceiling — scoped to the calibration ruleset only

The **≤ 6.0** bar (measured calibrated spread **5.81**, headroom 0.19) is
**retired as a shipped-game ceiling**. It survives only as this batch's own
historical bar: it describes the non-shipped calibration ruleset (attrition off,
loser attenuation off) the tuning search ran on, and must never be read as a
current-configuration figure. The ceiling is a *documented* bar, not a code
guard (the per-epoch deck-parity guard is separate and unaffected).

## Current-configuration verdict: the shipped game breaches and needs a retune

> **Superseded by the symmetric damage-exchange re-record (2026-11-27).** The
> verdict below is the 2026-11-14 decision, taken on the pre-exchange
> arithmetic. The shipped symmetric damage-exchange ruleset
> (RISE-0MWKP0SOS003607R) re-recorded the strategic cadence at base `f243089`:
> **0.524** win rate / **1.40** VP spread — **inside** the accepted envelope
> (win rate ≥ 0.38, VP spread ≤ 1.9). The `instantFaceOff` residual breach
> (**0.908 / 13.44**) is **resolved by retirement** (RISE-0MWZC2GPP0092ANH); the
> superseded retune follow-up RISE-0MWXFK94X0035KEA never landed, so this figure
> is that mechanic's era history, not a current baseline. See
> [`README.md`](./README.md#reference-player-calibration-the-calibration-ruleset-and-the-shipped-configuration-verdict-rise-0mw3gubza009ekre--rise-0mwavdpyp009o77v)
> and [`face-off-damage-exchange-decision.md`](./face-off-damage-exchange-decision.md)
> for the current record (RISE-0MWT9SM3M0003GC3 AC7/AC8).

The producer's directive is that balance is judged on the **current feature-flag
configuration**. On the flags of the day (including the immobility end and the
wall end, Q2=A, plus the then-current face-off loser attenuation) the
committed 250-seed `rising-sweep` payloads recorded:

| Player | Win rate | Player / adversary VP | VP spread | Verdict vs current 1.9 ceiling |
| --- | --- | --- | --- | --- |
| strategic (calibrated, `hold: 0.25`) | **0.744** | **21.69 / 14.57** | **7.12** | **BREACH** |
| legacy-single (non-stacking) | **0.472** | **15.73 / 16.57** | **0.84** | met |

- **Governing ceiling.** The **current accepted** ceiling is a win-rate floor
  **0.38** and a VP-spread ceiling **1.9** (producer ruling A,
  RISE-0MVZEOVQG0075XSU), superseding the 0.40–0.60 / ≤ 1 retune envelope.
- **Breach and delegation.** The strategic spread breaches 1.9, so a deck-neutral,
  policy-first retune is required; the producer directed a **new rebalance item,
  RISE-0MWC9J1OD001CT26**, to own it (no lever authorised or shipped here). The
  non-stacking player is inside the envelope (0.84 spread, 0.472 win rate) and
  its win rate is a floor guard on that retune.
- **Payloads are authoritative.** The figures above track the committed payloads;
  a later re-record moves the numbers, not the verdict.
- **Measurement scope corrected.** The 5.81 figure is a calibration-ruleset
  measurement, not a shipped-game one. No feature flag was changed to reach any
  target.

## Committed evidence

- [`rising-sweep-250-strategic-baseline/`](./rising-sweep-250-strategic-baseline/confirmed-clock-cadence.md)
  — pre-calibration baseline (`hold: 1`, base `69cebd9`): 0.564 win rate,
  spread 6.66.
- [`rising-sweep-250-strategic-player-calibrated/`](./rising-sweep-250-strategic-player-calibrated/confirmed-clock-cadence.md)
  — calibrated sweep (`hold: 0.25`, base `52eb249`): 0.552 win rate, VP
  12.88 / 7.07, spread 5.81.
- [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)
  — the **current-configuration** strategic sweep (base `de13142`,
  re-recorded under the wall end and loser attenuation): 0.744 win rate, VP
  21.69 / 14.57, spread **7.12**.
- [`rising-sweep-250-legacy-single/`](./rising-sweep-250-legacy-single/confirmed-clock-cadence.md)
  — the **current-configuration** non-stacking sweep (base `6dc17bf`): 0.472 win
  rate, VP 15.73 / 16.57, spread **0.84**.
- [`rising-sweep-250-strategic-player-instantFaceOff/`](./rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.md)
  — the armed/disarmed strategic baseline for the disposal mechanic, re-measured
  at `hold: 0.25`.
- The weight-sensitivity grids
  ([`…-sensitivity/`](./rising-sweep-250-strategic-player-sensitivity/weight-sensitivity.md),
  [`…-sensitivity-instantFaceOff/`](./rising-sweep-250-strategic-player-sensitivity-instantFaceOff/weight-sensitivity.md))
  are re-measured around the calibrated default vector.

No committed report is hand-edited: every payload above was produced by
`scripts/rising-cadence-report.ts` on a clean base commit, and the corpus-label
guard pins each payload's hash.

## Attestation

- **Deck-neutral:** `git diff` of `src/data/spirit-strengths.json` and
  `src/data/adversaries.json` against `dev` is empty; rock-paper-scissors
  balance and the per-epoch `|Δ| ≤ 1` guard are untouched.
- **Instrument, not shipped rules:** the calibration is the harness's declared
  weights in `tests/`, not `src/`; it sets the balance bar a plausible human
  measures against. The shipped adversary and rules are unchanged.
- **Reproduce:** both calibration sweeps are measured with attrition and loser
  attenuation off (the ruleset the 6.66 premise was taken under) and the report
  command records both flags; the shipped-ruleset strategic baselines use the
  default ruleset.

## Retune escalation and park decision (RISE-0MWC9J1OD001CT26)

The retune item re-baselined the current-configuration reading on its
implementation base commit (`2cc50c4`, clean): strategic **0.744 / 21.69 /
14.57 → spread 7.12**; legacy-single **0.520 / 11.86 / 12.46 → spread 0.60**
(`docs/balance/rising-sweep-250-retune-before/` and its `-legacy-single`
twin).

### The authorised-lever frontier (F4, RISE-0MWCQ6L5500931A6)

The measurement-first search (producer Q1 = C: shipped adversary appetite first,
then reference-player instrument weights, on the same 250 seeds and the same
default ruleset) is committed under
`docs/balance/rising-sweep-250-retune-candidates/`. **No candidate reaches
spread ≤ 1.9 with both win rates ≥ 0.38.**

| row | candidate vector | strategic win / spread | legacy win / spread | rejection |
|---|---|---|---|---|
| `dst1` | deepStackThreshold=1 | 0.608 / 3.87 | 0.092 / 10.80 | legacy collapses (the 0.092 precedent) |
| `denEnemy3_pDenial1` | denial-enemy 3 + player denial=1 | 0.716 / 5.29 | 0.304 / 2.83 | legacy below 0.38 floor |
| `pDenial1` | player denial=1 | 0.740 / 5.96 | 0.520 / 0.60 | best legacy-safe, 3.1× ceiling |

The appetite demonstrably fires (deep-contest 317 → 461–871; denial-rung fires
22 → 1314) but the strategic player converts the decisive face-offs (win rate
0.71–0.79), so the appetite transfers only ~1.5–3.2 VP per match; the instrument
family is weak and non-monotonic. The full archive (all rejected rows, the
labelled screens and reproduce commands) is `candidates.md` in the frontier
directory.

### Decision — park the retune (producer answer C, 2026-11-14)

The producer ruled **C: park the retune with the escalation evidence committed**.
No lever is shipped: `src/TheRisingAdversary.ts` and
`tests/the-rising/risingMatchHarness.ts` are unchanged by this item, and
`src/data/spirit-strengths.json` / `src/data/adversaries.json` remain
byte-identical (the per-epoch `|Δ| ≤ 1` parity guard stays green).

### Residual gap

The best recorded spreads are **5.29** (appetite + instrument combined,
legacy-breaching) and **5.96** (instrument-only, legacy-safe) against the
accepted **1.9** ceiling — a factor of **2.8–3.1**. The before reading (7.12)
stands, so the strategic **breach verdict** above is unchanged. A future ceiling
re-baseline, or an authorised-lever widening (e.g. a deck-neutral rules lever —
not authorised under Q1 = C), remains available as a producer decision
(precedent RISE-0MW3GUBZA009EKRE); this record documents the outcome without
resolving it.
