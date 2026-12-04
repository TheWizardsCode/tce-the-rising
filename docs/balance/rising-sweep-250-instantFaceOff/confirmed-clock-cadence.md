# Headless-match cadence report

Generated 2026-11-27T01:05:36.716Z from base commit `9bda8dba` by `scripts/rising-cadence-report.ts`.

> This sweep was measured with the **legacy-single** reference player — the constructive pre-seam opponent that never stacked contest cards. Reproduce: `npx vite-node --script scripts/rising-cadence-report.ts --player-policy legacy-single --seeds <count> --write docs/balance/<directory>`.

## Sample

- Seeds: **250** (`rising-sweep-0` … `rising-sweep-249`)
- Deck: the shipped 67-spirit roster (`src/data/adversaries.json`)
- Mechanic measured: **instantFaceOff** (build-resolved by `VITE_RISING_PROGRESSION_MECHANIC`; every resolved card leaves the board (loser to its owner's face-up discard pile, winner to the bottom of its owner's draw deck))
- Player policy: **legacy-single** (`--player-policy`; `strategic` is the harness default, `legacy-single` reproduces the historical constructive opponent, `stack-max` is the declared largest-stack bracket)
- Deep-stack threshold: **2** (`--deep-stack-threshold`; the shipped constant)
- Slot-0 contest weight: **3** (the shipped constant)
- Deep-stack trigger: **armed** only (pass `--trigger-companion` for the disarmed reading on the same batch)
- Reproduce: `VITE_RISING_PROGRESSION_MECHANIC=instantFaceOff VITE_RISING_FACE_OFF_SUPPORT_SWEEP=true VITE_RISING_TIMELINE_VICTORY=true npx vite-node --script scripts/rising-cadence-report.ts --seeds 250 --seed-prefix rising-sweep --player-policy legacy-single --compare --write docs/balance/rising-sweep-250-instantFaceOff`
- Reproduction sub-batch: `rising-sweep-0`, `rising-sweep-1`, `rising-sweep-2` (re-run in-process; the committed per-seed figures are in the `reproduction` payload block)

## Headline cadence

| Metric | Value |
| --- | --- |
| Matches | 250 |
| Average boards resolved | 0.00 |
| Median boards resolved | 0 |
| Single-board matches | 0 (0.0%) |
| Ends by deck exhaustion | 124 (49.6%) |
| Ends by completed wall | 126 (50.4%) |
| Average immediate face-offs per match | 43.644 |
| Average timeline shifts per match | 0 |
| Resolved face-offs | 10911 |
| Denial-rung fires | 222 (142 seeds) |
| Multi-card non-winning contest admissions | 30 (28 seeds) |
| Winners replayed from the deck bottom | 2053 (157 seeds) |

## Before / after the retune

Baseline: **pre-retune (RISE-0MVJZB2HT00239HH, bf7a7ad)** (1,000 seeds, 66-card deck).

| Metric | Before | After (this sweep) |
| --- | --- | --- |
| Average boards resolved | 2.10 | 0.00 |
| Median boards resolved | 2 | 0 |
| Single-board matches | 43.4% | 0.0% |
| Ends by deck exhaustion | 0.0% | 49.6% |
| Average player turns per match | 21.19 | 239.61 |

## Boards resolved per match

- Distribution (count×matches): 0×250
- p50 0, p90 0, max 0
- Player turns per match: average 239.61, p50 274, p90 323, max 351

## Outcomes

- Player win rate (a level **match-level** VP standing counts as a win — decision D2): 76.0% — 190 wins, 22 match-level ties
- Duel-level ties (a drawn face-off destroys both cards and scores nothing — decision D4): 3232 of 10911 resolved face-offs (29.6%), 543 of them at slot 0
- Average victory points: player 22.46, adversary 19.35
- Average match length: 239.61 player turns (p50 274, p90 323, max 351)

## Player stacking and the deep-stack trigger

The reference opponent's stacking behaviour and the deep-stack contest
trigger's hits on this batch, folded from the harness's own per-match records
(RISE-0MW3N3K65002K7EB): a **contest stack** is an adversary play committing
more than one card into a player-held slot, and a **deep-contest placement** is
such a contest against a player stack at least the deep-stack threshold deep.

- Player plays: 12129; multi-card plays: 0
- Stacking rate (multi-card plays): 0.0%
- Mean player stack depth left behind: 0.73 (max 1)
- Trigger hits: 30 contest stacks, of which 0 are deep-contest placements against a player stack at least 2 deep

## Per-mechanic comparison (same 250 seeds)

Every shipped progression mechanic, swept in this run over the **same** seeded batch.

| Metric | instantFaceOff | progressiveFaceOff |
| --- | --- | --- |
| Average player turns per match | 239.61 | 164.32 |
| Average immediate face-offs per match | 43.64 | 30.18 |
| Average timeline shifts per match | 0.00 | 0.00 |
| Ends by deck exhaustion | 124 | 118 |
| Player win rate (ties count as wins) | 76.0% | 54.0% |
| Average victory points: player / adversary | 22.46 / 19.35 | 10.86 / 11.44 |
| Winners replayed from the deck bottom | 2053 | 0 |
| Deliberate adversary sacrifices | 3311 | 0 |
| Denial-rung fires | 222 | 117 |
| Multi-card non-winning contest admissions | 30 | 98 |
| Stacking rate (multi-card plays) | 0.0% | 0.0% |
| Mean player stack depth left behind | 0.73 | 0.70 |
| Contest stacks (adversary multi-card contests) | 30 | 98 |
| Deep-contest placements (trigger hits) | 0 | 0 |

Each column is one progression mechanic played over the **same** committed
250-seed batch (`rising-sweep-0` … `rising-sweep-249`). The two shipped
mechanics keep their winners on the board, so neither recycles a winner from
the deck bottom and neither values a deliberate loss.

## Disposal recycling and the deliberate sacrifice

Under `instantFaceOff` every resolved card leaves the board: the loser to
its owner's face-up discard pile (never reshuffled) and the winner to the
**bottom** of its owner's draw deck (drawn last), so a winner *can* return
and be replayed. The sweep records both sides of that rule:

- Face-off winners replayed after returning from the deck bottom: **2053** (18.8% of resolved face-offs; 157 of 250 seeds)
- Deliberate adversary sacrifices chosen (a losing, coexisting contest whose removal is worth more than the card given up): **3311** across 249 of 250 seeds

**Finding — this batch does replay returned winners.**
**2053** face-off winners were returned to the bottom of their owner's
deck and drawn again (18.8% of resolved face-offs, across
**157 of 250 seeds**), so the re-entry is **observable**
— not invisible — wherever a seed draws deep enough to reach the appended
winner.
This is not a stall or a dead-end (every match terminates on a completed
whole-timeline wall or on deck exhaustion — full immobility, RISE-0MW7V58ZP0058NMI),
and the mechanism is recorded end to end where a re-entry happens:
`HeadlessMatchSummary.winnerReentries` captures the replay, and the
**shallow-deck seeded fixture** proves it deterministically
(`tests/the-rising/TheRisingInstantFaceOffReentry.test.ts`, RISE-0MWXFYXX90099RYM).
**Producer question:** if the deck-bottom recycling is meant to be a *felt*
mechanic, its current draw-last position keeps it rare; no rule was tuned here.

**Finding — the disposal favours the player materially.** The disposal board is
sparser, and the player win rate (76.0%, ties counted as wins) matches the retired
clock mechanic's figure and is materially above the shipped winner-stays
`progressiveFaceOff` one, while the victory-point totals (player 22.46 vs
adversary 19.35) are the widest of the shipped mechanics. **Producer question:** acceptable
pacing, or a tuning follow-up once the mechanic is a ship candidate? No rule
was tuned here.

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
- End-reason split: deck-exhausted 124, timeline-control 126, masked-stall 0, stuck 0, turn-cap 0
- Masked-stall seeds: — (none)
- Discard escapes taken: player 11417, adversary 12397 (250 of 250 seeds)
- Retires taken (whole own stack off the timeline): player 0, adversary 0 (0 of 250 seeds)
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
