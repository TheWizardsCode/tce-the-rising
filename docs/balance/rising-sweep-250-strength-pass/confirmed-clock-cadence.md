# Confirmed-clock cadence report

Generated 2026-11-01T04:51:00.188Z from base commit `e62feb3` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **legacy-single** reference player — the constructive pre-seam opponent that never stacked contest cards.  Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy legacy-single --seeds <count> --write docs/balance/<directory>`.

## Retune rule measured (historical)

The clock cadence below is reported for continuity with the committed historical
sweeps only: the death-date clock and its retune rule were removed with the
retired mechanic (RISE-0MVRZKAKN002SFWM), so under every shipped mechanic these
fields are **inert** (zero/empty).

- Per-board clock step cap recorded by the historical rule: **300 years**
- Stored clock clamp recorded by the historical rule: **1916** (`RISING_FINAL_YEAR`)
- Historical rule: `clock = min(min(max(clock, latest winning death year), clock + 300), 1916)`

When a historical sweep did record a live clock, **overshoot** was measured on the
**stored end clock** after the clamp. The **raw** latest winning death year is
reported separately as the cadence *input*: it was not clamped by the rule.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately; the retired clock cadence fields read zero/empty by design)
- Slot-0 contest weight: **3** (the shipped constant)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends at 1916 clock cap | 0 (0.0%) |
| Ends by deck exhaustion | 3 (1.2%) |
| Ends on the `last-slot` rule | 247 (98.8%) |
| Average immediate face-offs per match | 8.904 |
| Average timeline shifts per match | 1.052 |
| Winners replayed from the deck bottom | 0 (0 seeds) |
| Matches overshooting 1916 (stored clock) | 0 (0.0%) |
| Matches overshooting 1916 (raw winning year) | 0 (0.0%) |
| Average per-board clock step | 0 years |
| Max per-board clock step | 0 years |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends at 1916 clock cap | 100.0% | 0.0% |
| Ends by deck exhaustion | 0.0% | 1.2% |
| Matches overshooting 1916 (stored clock) | 30.3% | 0.0% |
| Average player turns per match | 21.19 | 39.72 |
| Per-board clock step p50 / p95 / max | 139 / 757 / 784 | 0 / 0 / 0 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 39.72, p50 33, p90 66, max 229

## Per-board clock step

- Boards measured: 0
- p50 0, p75 0, p90 0, p95 0, p99 0, max 0
- Steps above 100 years: 0; above 300: 0; above 600: 0
- No step may exceed the 300-year cap.

## Overshoot (stored end clock > 1916)

- Overshooting matches: 0 (0.0%), of which 0 ended at the clock cap
- Stored end clocks after 1916 (year×matches): —

### Raw input (latest winning death year > 1916)

- Matches whose winners date past 1916: 0 (0.0%), of which 0 ended at the clock cap
- Raw latest winning death years (year×matches): —

## End clock

- min 0, p50 0, max 0, average 0
- Most common end clocks (year×matches): 0×250

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 40.8% — 102 wins, 10 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 390 of 2226 resolved face-offs (17.5%), 35 of them at slot 0
- Average victory points: player 6.55, adversary 9.44
- Average match length: 39.72 player turns (p50 33, p90 66, max 229)

## Per-mechanic comparison (same 250 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 39.72 |
| Average immediate face-offs per match | 8.90 |
| Average timeline shifts per match | 1.05 |
| Ends on the `last-slot` rule | 247 |
| Ends by deck exhaustion | 3 |
| Ends at the 1916 clock cap | 0 |
| Player win rate (ties count as wins) | 40.8% |
| Average victory points: player / adversary | 6.55 / 9.44 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |

Each column is one progression mechanic played over the **same** committed
250-seed batch (`rising-sweep-0` … `rising-sweep-249`). The two shipped
mechanics keep their winners on the board, so neither recycles a winner from
the deck bottom and neither values a deliberate loss.

## Dead-ends masked by the old `pass` path

A **masked stall** was a turn on which a side had **no legal action** — no legal
placement, no legal draw and no legal discard — so the harness's bare `pass` was
the only progress available. The discard action replaced that pass
(RISE-0MVLJDZ3H008G5VY AC1): a full side at the hand cap discards, a full side
with a legal draw draws, and the sweep must therefore record **zero** masked
stalls and zero `stuck` outcomes (RISE-0MVLJDRFV009EQO7 was the measurement that
proved the pre-change dead-ends; this sweep proves their removal).

- Matches with at least one masked stall: 0 (0.0%)
- Masked-stall turns (all sides): 0
- By side: player 0, adversary 0
- End-reason split: clock-1916 0, last-slot 247, deck-exhausted 3, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 439, adversary 810 (206 of 250 seeds)
- Seeds with illegal transitions: —

> A sweep that records **0** masked stalls, **0** `stuck` and **0** `turn-cap`
> outcomes while leaving the cadence targets unchanged is the ordered-placement/
> discard dead-end-elimination proof (RISE-0MVLJDZ3H008G5VY AC1/AC7).

## Traceability

- **RISE-0MVJZB2HT00239HH** — Re-evaluate confirmed-clock cadence — decision and pre-retune baseline
- **RISE-0MVB9KHH5008WFVX** — Original deferred cadence flag
- **RISE-0MV9MDU8N006HC93** — F12 end-to-end sweep (stale 22-card baseline)
- **RISE-0MVCG55LR0095AJJ** — Grace turn / side-full end-of-round trigger
- **RISE-0MVEX1Y9I0008QSK** — Deck growth 22 → 66 spirits
- **RISE-0MV75X0CS0059QL1** — Core-loop epic (confirmed-loop rules)
- **RISE-0MVK049JA002FAIX** — Retune parent: cap the per-board advance and clamp the clock
- **RISE-0MVKU0ULC004MH6X** — Implementation: 300-year step cap + 1916 clamp
- **RISE-0MVKU0XAY0082QO6** — Re-measure cadence, retune sweep thresholds, publish this report
- **RISE-0MVLFNI8I004PK1B** — Parent: enforce chronological placement + add discard (dead-end elimination)
- **RISE-0MVLJDRFV009EQO7** — Dead-end sweep instrumentation and pre-change baseline (masked stalls)
- **RISE-0MVLJDVY600636W9** — Ordered placement for the adversary (state and AI slice)
- **RISE-0MVLJDY46000S9I7** — Discard interaction, layout and AI discard policy (UI slice)
- **RISE-0MVLJDZ3H008G5VY** — Dead-end elimination sweep and balance (this report: pass replaced by discard, zero masked stalls)
- **RISE-0MVPXOACP002W94Z** — Acceptance tests: instant face-off disposal and zones
- **RISE-0MVPXOD4E009V20N** — Turn-controller wiring for instantFaceOff (disposal presentation)
- **RISE-0MVPXOELJ0039KAL** — Adversary strategic-sacrifice objective
- **RISE-0MVPXOHUW0084KDL** — Validation sweep: re-entry, sacrifice and 250-seed instantFaceOff cadence (this report)
- **RISE-0MVRMIF0T008A72W** — Adversary tilt: neutral tie and the re-derived slot-0 contest weight (this report's weight sweep)

MEASUREMENT-ONLY: this report changes no rule; a balance retune is a separate work item.
