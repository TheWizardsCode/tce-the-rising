# Headless-match cadence report

Generated 2026-12-29T05:11:12.229Z from base commit `2e0bb1e4` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **strategic** reference player — the scoring opponent that stacks when stacking pays. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy strategic --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 68-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately)
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** at 2 and **disarmed** at 69 on the same seeds
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy strategic --trigger-companion --one-ply --write docs/balance/rising-sweep-250-retire-advantage`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 99 (39.6%) |
| Ends by completed wall | 151 (60.4%) |
| Average immediate face-offs per match | 31.632 |
| Average timeline shifts per match | 0 |
| Resolved face-offs | 7908 |
| Denial-rung fires | 58 (45 seeds) |
| Multi-card non-winning contest admissions | 50 (42 seeds) |
| Winners replayed from the deck bottom | 0 (0 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 39.6% |
| Average player turns per match | 21.19 | 174.74 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 174.74, p50 197, p90 249, max 262

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 52.8% — 132 wins, 13 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 1970 of 7908 resolved face-offs (24.9%), 331 of them at slot 0
- Average victory points: player 17.7, adversary 16.82
- Average match length: 174.74 player turns (p50 197, p90 249, max 262)

## Final chances

A completed whole-timeline wall is no longer an instant match end
(RISE-0MX1TBYQ4005NWI3): the opponent gets one final turn, which either
**breaks** the wall (a win or a tie) or leaves it **survived**. The counters
below are the harness's own per-match records, folded — never re-derived from
the end-reason split.

- Final chances granted / broken / survived: **264** / **113** / **151**
- Break rate (broken / granted): 42.8%; survival rate (survived / granted): 57.2%
- Chances granted per match (count×matches): 1×110, 0×77, 2×44, 3×13, 4×4, 5×1, 6×1
- Most chances granted in one match: **6**; matches with more than one grant: **63** (rising-sweep-0, rising-sweep-10, rising-sweep-11, rising-sweep-19, rising-sweep-22, rising-sweep-24, rising-sweep-26, rising-sweep-27, rising-sweep-28, rising-sweep-29, rising-sweep-34, rising-sweep-41, rising-sweep-42, rising-sweep-50, rising-sweep-53, rising-sweep-57, rising-sweep-65, rising-sweep-67, rising-sweep-68, rising-sweep-70, rising-sweep-73, rising-sweep-75, rising-sweep-82, rising-sweep-87, rising-sweep-88, rising-sweep-95, rising-sweep-108, rising-sweep-114, rising-sweep-115, rising-sweep-122, rising-sweep-123, rising-sweep-124, rising-sweep-125, rising-sweep-127, rising-sweep-130, rising-sweep-133, rising-sweep-137, rising-sweep-142, rising-sweep-144, rising-sweep-154, rising-sweep-162, rising-sweep-170, rising-sweep-174, rising-sweep-182, rising-sweep-189, rising-sweep-190, rising-sweep-196, rising-sweep-202, rising-sweep-203, rising-sweep-204, rising-sweep-206, rising-sweep-207, rising-sweep-208, rising-sweep-212, rising-sweep-214, rising-sweep-215, rising-sweep-218, rising-sweep-220, rising-sweep-227, rising-sweep-233, rising-sweep-236, rising-sweep-241, rising-sweep-245)
- Ends on a surviving wall (`timeline-control`): **151** (60.4%) — reported separately from the counters, because a `timeline-control` end need not be a survived final chance (an immobile opponent also ends there)
- Rule-driven ends: deck exhaustion **99**, surviving wall **151**; masked stalls **0**, `stuck` **0**, `turn-cap` **0** — every match is bounded by a rule-driven end

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 10223; multi-card plays: 1055
- Stacking rate (multi-card plays): 10.3%
- Mean player stack depth left behind: 1.29 (max 8)
- Trigger hits: 366 contest stacks, of which 341 are deep-contest placements against a player stack at least 2 deep

## Adversary placement quality

Folded from the harness's per-placement records: how often each adversary
play lands in the card's own epoch band, how far off-epoch it is, and how
often the play extends an own stack instead of opening a fresh slot.

- Placements: **7189**
- In the card's epoch band: **4136** (57.5%); earlier than it: **2887** (40.2%); later than it: **166** (2.3%)
- Mean absolute date-fit distance (bands): **0.66**
- Own-stack extensions: **0** (0.0%)
- Own cards left on final boards: 444; deepest own stack: **1**; stack-depth histogram (depth×slots): 0×806, 1×444

## Search cost and sweep wall-clock

The search cost is folded from the harness's own per-match records
(RISE-0MWO54L3Z008CRAN): one **node** is one fully scored candidate action at
any ply — the unit the design record's `SEARCH_VISIT_BUDGET` caps — so a sweep
measures the search's strength and its cost on one instrument. A policy that
takes no searched decision records zeros here rather than a missing figure, so a
before payload and an after payload stay directly comparable.

| Metric | Value |
| --- | --- |
| Search configured | **no** — the one-ply ladder takes no searched decision |
| Visit budget per decision | — |
| Searched decisions | 0 (0 of 250 matches) |
| Nodes visited per decision (mean / p50 / p90 / max) | 0 / 0 / 0 / 0 |
| Decisions that spent the whole cap | 0 |
| Sweep wall-clock | 570247.2 ms (2281.0 ms/match over 250 seeds) |
| Measured on | linux/x64, AMD Ryzen 7 4800H with Radeon Graphics, 16 CPUs, node v22.22.1 |

> The wall-clock is **measured overhead, not a benchmark claim**: it is the
> elapsed time of this sweep on the machine above, over the seed count named.

### Armed vs disarmed deep-stack trigger (same batch)

The trigger was measured twice on the **identical** seed batch: **armed** at the
shipped threshold, and **disarmed** at a threshold above the deepest player
stack the armed batch left behind. The two readings therefore differ only in
whether the trigger could fire, so the measured effect is attributable to the
trigger rather than to the changed reference opponent
(RISE-0MW3N3LMI0081XZ7 AC2).

| Metric | Armed (threshold 2) | Disarmed (threshold 69) |
| --- | --- | --- |
| Player plays | 10223 | 10163 |
| Multi-card plays | 1055 | 1058 |
| Stacking rate | 10.3% | 10.4% |
| Mean player stack depth | 1.29 | 1.35 |
| Max player stack depth | 8 | 8 |
| Contest stacks | 366 | 84 |
| Deep-contest placements (trigger hits) | 341 | 0 |
| Player win rate | 52.8% | 81.6% |
| Average victory points (player / adversary) | 17.7 / 16.82 | 19.24 / 10.77 |

- The disarm threshold exceeds the armed batch's deepest player stack: **yes**
- Both readings ran the same seed batch: **yes**

## Per-mechanic comparison (same 250 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 174.74 |
| Average immediate face-offs per match | 31.63 |
| Average timeline shifts per match | 0.00 |
| Ends by deck exhaustion | 99 |
| Player win rate (ties count as wins) | 52.8% |
| Average victory points: player / adversary | 17.7 / 16.82 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |
| Denial-rung fires | 58 |
| Multi-card non-winning contest admissions | 50 |
| Stacking rate (multi-card plays) | 10.3% |
| Mean player stack depth left behind | 1.29 |
| Contest stacks (adversary multi-card contests) | 366 |
| Deep-contest placements (trigger hits) | 341 |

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

The **retire** is reported beside them (RISE-0MWKLL5IN007W3M1): the whole own
stack off the timeline to that side's discard pile, taken only where no legal
ordered placement and no legal draw remain and the retirement unblocks a hand
card. It is counted per side from the harness's own records, so the figure is
the action count — never a discard pile that also holds discards and face-off
losers.

- Matches with at least one masked stall: 0 (0.0%)
- Masked-stall turns (all sides): 0
- By side: player 0, adversary 0
- End-reason split: deck-exhausted 99, timeline-control 151, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 3786, adversary 5187 (250 of 250 seeds)
- Retires taken (whole own stack off the timeline): player 1848, adversary 1054 (247 of 250 seeds)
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
- **RISE-0MX1TBYQ4005NWI3** — A final chance — the whole-timeline wall now grants the opponent one final turn
- **RISE-0MXDQLJRM005PFF3** — Balance: wall survival/break measurement and the committed final-chance sweeps (this report)

MEASUREMENT-ONLY: this report changes no rule; a balance retune is a separate work item.
