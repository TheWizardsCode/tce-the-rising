# Reference-player calibration: decision record and re-baselined VP-spread ceiling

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

**Envelope verdict: win rate MET, VP spread BREACHED (and re-baselined by
producer decision).** Calibrated 250-seed `progressiveFaceOff`:
player win rate **0.552** (project envelope 0.40–0.60 — met) and average VP
spread **5.81** (project ceiling ≤ 1 — breached). The ceiling is re-baselined
below rather than forced, because reaching ≤ 1 requires an adversary that
dominates a non-stacking player.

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

## Re-baselined VP-spread ceiling

The project ceiling for `progressiveFaceOff` is re-baselined from **≤ 1** to
**≤ 6.0** (measured calibrated spread **5.81**, headroom 0.19). The ceiling is a
*documented* bar, not a code guard (the per-epoch deck-parity guard is separate
and unaffected). The **win rate (0.40–0.60) stays the gated dimension.** A real
reduction toward the original ≤ 1 target — without dominating a non-stacking
player — is tracked by **RISE-0MWAVDPYP009O77V**; that follow-up owns tightening
the documented ceiling again if it succeeds.

## Committed evidence

- [`rising-sweep-250-strategic-baseline/`](./rising-sweep-250-strategic-baseline/confirmed-clock-cadence.md)
  — pre-calibration baseline (`hold: 1`, base `69cebd9`): 0.564 win rate,
  spread 6.66.
- [`rising-sweep-250-strategic-player-calibrated/`](./rising-sweep-250-strategic-player-calibrated/confirmed-clock-cadence.md)
  — calibrated sweep (`hold: 0.25`, base `52eb249`): 0.552 win rate, VP
  12.88 / 7.07, spread 5.81.
- [`rising-sweep-250-strategic-player/`](./rising-sweep-250-strategic-player/confirmed-clock-cadence.md)
  and [`rising-sweep-250-strategic-player-instantFaceOff/`](./rising-sweep-250-strategic-player-instantFaceOff/confirmed-clock-cadence.md)
  — the armed/disarmed strategic baselines, re-measured at `hold: 0.25`.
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
