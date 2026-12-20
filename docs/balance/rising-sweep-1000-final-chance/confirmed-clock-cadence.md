# Headless-match cadence report

Generated 2026-12-20T18:57:16.731Z from base commit `f417da5a` by `scripts/rising-cadence-report.ts`.

## Sample

- Seeds: **1000** (`rising-sweep-0` … `rising-sweep-999`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **progressiveFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; contested slots resolve immediately)
- Player policy: **strategic** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** only (pass `--trigger-companion` for the disarmed reading on the same batch)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=progressiveFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 1000 --seed-prefix rising-sweep --player-policy strategic --one-ply --write docs/balance/rising-sweep-1000-final-chance`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 1000 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 373 (37.3%) |
| Ends by completed wall | 627 (62.7%) |
| Average immediate face-offs per match | 32.251 |
| Average timeline shifts per match | 0 |
| Resolved face-offs | 32251 |
| Denial-rung fires | 239 (198 seeds) |
| Multi-card non-winning contest admissions | 211 (183 seeds) |
| Winners replayed from the deck bottom | 0 (0 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 37.3% |
| Average player turns per match | 21.19 | 172.6 |

## Boards resolved per match

- Distribution (count×matches): 0×1000
- p50 0, p90 0, max 0
- Player turns per match: average 172.6, p50 187, p90 251, max 266

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 59.0% — 590 wins, 50 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 8138 of 32251 resolved face-offs (25.2%), 1361 of them at slot 0
- Average victory points: player 18.81, adversary 16.37
- Average match length: 172.6 player turns (p50 187, p90 251, max 266)

## Final chances

A completed whole-timeline wall is no longer an instant match end
(RISE-0MX1TBYQ4005NWI3): the opponent gets one final turn, which either
**breaks** the wall (a win or a tie) or leaves it **survived**. The counters
below are the harness's own per-match records, folded — never re-derived from
the end-reason split.

- Final chances granted / broken / survived: **1103** / **476** / **627**
- Break rate (broken / granted): 43.2%; survival rate (survived / granted): 56.8%
- Chances granted per match (count×matches): 1×478, 0×291, 2×138, 3×54, 4×23, 5×9, 8×3, 6×2, 7×2
- Most chances granted in one match: **8**; matches with more than one grant: **231** (rising-sweep-0, rising-sweep-6, rising-sweep-10, rising-sweep-22, rising-sweep-24, rising-sweep-26, rising-sweep-29, rising-sweep-31, rising-sweep-46, rising-sweep-49, rising-sweep-50, rising-sweep-52, rising-sweep-57, rising-sweep-64, rising-sweep-65, rising-sweep-67, rising-sweep-73, rising-sweep-77, rising-sweep-80, rising-sweep-81, rising-sweep-83, rising-sweep-85, rising-sweep-87, rising-sweep-99, rising-sweep-100, rising-sweep-112, rising-sweep-115, rising-sweep-116, rising-sweep-121, rising-sweep-123, rising-sweep-127, rising-sweep-129, rising-sweep-130, rising-sweep-133, rising-sweep-137, rising-sweep-143, rising-sweep-146, rising-sweep-154, rising-sweep-155, rising-sweep-161, rising-sweep-167, rising-sweep-173, rising-sweep-174, rising-sweep-178, rising-sweep-183, rising-sweep-184, rising-sweep-189, rising-sweep-190, rising-sweep-202, rising-sweep-204, rising-sweep-206, rising-sweep-207, rising-sweep-208, rising-sweep-212, rising-sweep-220, rising-sweep-226, rising-sweep-227, rising-sweep-240, rising-sweep-241, rising-sweep-245, rising-sweep-248, rising-sweep-249, rising-sweep-256, rising-sweep-257, rising-sweep-259, rising-sweep-265, rising-sweep-268, rising-sweep-273, rising-sweep-274, rising-sweep-281, rising-sweep-282, rising-sweep-287, rising-sweep-289, rising-sweep-292, rising-sweep-293, rising-sweep-299, rising-sweep-301, rising-sweep-305, rising-sweep-306, rising-sweep-310, rising-sweep-313, rising-sweep-315, rising-sweep-322, rising-sweep-323, rising-sweep-324, rising-sweep-327, rising-sweep-328, rising-sweep-332, rising-sweep-335, rising-sweep-343, rising-sweep-345, rising-sweep-346, rising-sweep-349, rising-sweep-351, rising-sweep-360, rising-sweep-361, rising-sweep-368, rising-sweep-371, rising-sweep-373, rising-sweep-375, rising-sweep-396, rising-sweep-400, rising-sweep-408, rising-sweep-412, rising-sweep-416, rising-sweep-420, rising-sweep-425, rising-sweep-426, rising-sweep-427, rising-sweep-432, rising-sweep-434, rising-sweep-438, rising-sweep-442, rising-sweep-455, rising-sweep-468, rising-sweep-475, rising-sweep-476, rising-sweep-478, rising-sweep-480, rising-sweep-486, rising-sweep-490, rising-sweep-491, rising-sweep-496, rising-sweep-498, rising-sweep-510, rising-sweep-512, rising-sweep-519, rising-sweep-523, rising-sweep-529, rising-sweep-538, rising-sweep-540, rising-sweep-545, rising-sweep-555, rising-sweep-559, rising-sweep-561, rising-sweep-565, rising-sweep-568, rising-sweep-570, rising-sweep-571, rising-sweep-574, rising-sweep-576, rising-sweep-579, rising-sweep-581, rising-sweep-590, rising-sweep-602, rising-sweep-605, rising-sweep-612, rising-sweep-613, rising-sweep-617, rising-sweep-618, rising-sweep-621, rising-sweep-622, rising-sweep-627, rising-sweep-635, rising-sweep-640, rising-sweep-641, rising-sweep-646, rising-sweep-648, rising-sweep-652, rising-sweep-657, rising-sweep-662, rising-sweep-669, rising-sweep-674, rising-sweep-681, rising-sweep-704, rising-sweep-706, rising-sweep-710, rising-sweep-712, rising-sweep-718, rising-sweep-722, rising-sweep-730, rising-sweep-735, rising-sweep-737, rising-sweep-741, rising-sweep-743, rising-sweep-744, rising-sweep-754, rising-sweep-766, rising-sweep-770, rising-sweep-784, rising-sweep-789, rising-sweep-790, rising-sweep-791, rising-sweep-797, rising-sweep-798, rising-sweep-802, rising-sweep-804, rising-sweep-817, rising-sweep-820, rising-sweep-823, rising-sweep-825, rising-sweep-837, rising-sweep-838, rising-sweep-840, rising-sweep-842, rising-sweep-843, rising-sweep-845, rising-sweep-846, rising-sweep-860, rising-sweep-863, rising-sweep-868, rising-sweep-870, rising-sweep-872, rising-sweep-879, rising-sweep-884, rising-sweep-890, rising-sweep-899, rising-sweep-900, rising-sweep-903, rising-sweep-904, rising-sweep-905, rising-sweep-909, rising-sweep-912, rising-sweep-916, rising-sweep-917, rising-sweep-920, rising-sweep-924, rising-sweep-933, rising-sweep-938, rising-sweep-947, rising-sweep-951, rising-sweep-956, rising-sweep-958, rising-sweep-964, rising-sweep-969, rising-sweep-985, rising-sweep-986, rising-sweep-990, rising-sweep-993, rising-sweep-994, rising-sweep-998)
- Ends on a surviving wall (`timeline-control`): **627** (62.7%) — reported separately from the counters, because a `timeline-control` end need not be a survived final chance (an immobile opponent also ends there)
- Rule-driven ends: deck exhaustion **373**, surviving wall **627**; masked stalls **0**, `stuck` **0**, `turn-cap` **0** — every match is bounded by a rule-driven end

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 40219; multi-card plays: 4239
- Stacking rate (multi-card plays): 10.5%
- Mean player stack depth left behind: 1.26 (max 8)
- Trigger hits: 1464 contest stacks, of which 1349 are deep-contest placements against a player stack at least 2 deep

## Adversary placement quality

Folded from the harness's per-placement records: how often each adversary
play lands in the card's own epoch band, how far off-epoch it is, and how
often the play extends an own stack instead of opening a fresh slot.

- Placements: **29496**
- In the card's epoch band: **17125** (58.1%); earlier than it: **11671** (39.6%); later than it: **700** (2.4%)
- Mean absolute date-fit distance (bands): **0.65**
- Own-stack extensions: **0** (0.0%)
- Own cards left on final boards: 1845; deepest own stack: **1**; stack-depth histogram (depth×slots): 0×3155, 1×1845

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
| Searched decisions | 0 (0 of 1000 matches) |
| Nodes visited per decision (mean / p50 / p90 / max) | 0 / 0 / 0 / 0 |
| Decisions that spent the whole cap | 0 |
| Sweep wall-clock | 2848579.5 ms (2848.6 ms/match over 1000 seeds) |
| Measured on | linux/x64, AMD Ryzen 7 4800H with Radeon Graphics, 16 CPUs, node v22.22.1 |

> The wall-clock is **measured overhead, not a benchmark claim**: it is the
> elapsed time of this sweep on the machine above, over the seed count named.

## Per-mechanic comparison (same 1000 seeds)

Only the report's own mechanic was swept on this run (pass `--compare` to measure all shipped mechanics).

| Metric | progressiveFaceOff |
| --- | --- |
| Average player turns per match | 172.60 |
| Average immediate face-offs per match | 32.25 |
| Average timeline shifts per match | 0.00 |
| Ends by deck exhaustion | 373 |
| Player win rate (ties count as wins) | 59.0% |
| Average victory points: player / adversary | 18.81 / 16.37 |
| Winners replayed from the deck bottom | 0 |
| Deliberate adversary sacrifices | 0 |
| Denial-rung fires | 239 |
| Multi-card non-winning contest admissions | 211 |
| Stacking rate (multi-card plays) | 10.5% |
| Mean player stack depth left behind | 1.26 |
| Contest stacks (adversary multi-card contests) | 1464 |
| Deep-contest placements (trigger hits) | 1349 |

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

The **retire** is reported beside them (RISE-0MWKLL5IN007W3M1): the whole own
stack off the timeline to that side's discard pile, taken only where no legal
ordered placement and no legal draw remain and the retirement unblocks a hand
card. It is counted per side from the harness's own records, so the figure is
the action count — never a discard pile that also holds discards and face-off
losers.

- Matches with at least one masked stall: 0 (0.0%)
- Masked-stall turns (all sides): 0
- By side: player 0, adversary 0
- End-reason split: deck-exhausted 373, timeline-control 627, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 14051, adversary 18956 (1000 of 1000 seeds)
- Retires taken (whole own stack off the timeline): player 6964, adversary 4079 (990 of 1000 seeds)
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
