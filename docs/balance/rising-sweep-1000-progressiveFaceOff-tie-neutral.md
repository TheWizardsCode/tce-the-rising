# Confirmed-clock cadence report

Generated 2026-11-01T00:13:13.646Z from base commit `844ae9b-dirty` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **legacy-single** reference player — the constructive pre-seam opponent that never stacked contest cards. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy legacy-single --seeds <count> --write docs/balance/<directory>`.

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

- Seeds: **1000** (`rising-sweep-0` … `rising-sweep-999`)
- Deck: the shipped 66-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately; the retired clock cadence fields read zero/empty by design)
- Slot-0 contest weight: **3** (the shipped constant)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 1000 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends at 1916 clock cap | 0 (0.0%) |
| Ends by deck exhaustion | 13 (1.3%) |
| Ends on the `last-slot` rule | 987 (98.7%) |
| Average immediate face-offs per match | 8.363 |
| Average timeline shifts per match | 0.985 |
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
| Ends by deck exhaustion | 0.0% | 1.3% |
| Matches overshooting 1916 (stored clock) | 30.3% | 0.0% |
| Average player turns per match | 21.19 | 37.94 |
| Per-board clock step p50 / p95 / max | 139 / 757 / 784 | 0 / 0 / 0 |

## Boards resolved per match

- Distribution (count×matches): 0×1000
- p50 0, p90 0, max 0
- Player turns per match: average 37.94, p50 32, p90 57, max 225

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
- Most common end clocks (year×matches): 0×1000

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 37.3% — 373 wins, 54 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 1350 of 8363 resolved face-offs (16.1%), 127 of them at slot 0
- Average victory points: player 5.73, adversary 9.13
- Average match length: 37.94 player turns (p50 32, p90 57, max 225)

## Slot-0 contest weight sweep (decision D4)

A drawn face-off is a mutual destruction — both cards leave and neither side
scores — so a **tied slot 0 scores `0`**, not the denial cost it carried while
the resolver called a tie a player win. The numeric `SLOT_ZERO_CONTEST_WEIGHT`
is therefore re-derived rather than inherited: every row below is the same
seeded batch re-run with the post-change rule and one candidate weight.

| W | Player win rate | Player / adversary VP | VP spread | Face-off ties | Slot-0 ties | Avg player turns | Last-slot ends | Deck-exhausted ends |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 36.8% (368/1000) | 5.98 / 9.42 | -3.44 | 1409 | 142 | 39.03 | 985 | 15 |
| 1 | 36.9% (369/1000) | 5.97 / 9.34 | -3.37 | 1397 | 140 | 38.96 | 985 | 15 |
| 2 | 37.2% (372/1000) | 5.75 / 9.17 | -3.42 | 1349 | 129 | 37.93 | 987 | 13 |
| 3 (**chosen**) | 37.3% (373/1000) | 5.73 / 9.13 | -3.4 | 1350 | 127 | 37.94 | 987 | 13 |
| 4 | 37.3% (373/1000) | 5.73 / 9.11 | -3.38 | 1349 | 127 | 37.9 | 987 | 13 |
| 5 | 37.3% (373/1000) | 5.69 / 9.11 | -3.42 | 1343 | 129 | 37.79 | 987 | 13 |
| 6 | 37.3% (373/1000) | 5.69 / 9.1 | -3.41 | 1344 | 129 | 37.78 | 987 | 13 |

Chosen: **W = 3** — 37.3% player win rate, VP spread -3.4, 1350 duel ties observed across 1000 seeds.

Win-rate standard error on this batch: **±1.5 points** (p = 0.373, n = 1000); the candidate range is 36.8–37.3 points, so a row inside that band is statistically indistinguishable from the chosen one.

A duel tie is priced at `0` under every candidate weight, so the table measures
the weight's effect on attack/loss and claim/denial decisions only; the tie
columns are the exposure those decisions act on, not a target of their own.

## Per-mechanic comparison (same 1000 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 37.94 |
| Average immediate face-offs per match | 8.36 |
| Average timeline shifts per match | 0.98 |
| Ends on the `last-slot` rule | 987 |
| Ends by deck exhaustion | 13 |
| Ends at the 1916 clock cap | 0 |
| Player win rate (ties count as wins) | 37.3% |
| Average victory points: player / adversary | 5.73 / 9.13 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |

Each column is one progression mechanic played over the **same** committed
1000-seed batch (`rising-sweep-0` … `rising-sweep-999`). The two shipped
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
- End-reason split: clock-1916 0, last-slot 987, deck-exhausted 13, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 1632, adversary 3454 (836 of 1000 seeds)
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
